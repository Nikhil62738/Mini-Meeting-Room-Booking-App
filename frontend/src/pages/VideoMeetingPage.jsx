import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  MonitorUp,
  MonitorOff,
  PhoneOff,
  MessageSquare,
  Send,
  Users,
  Copy,
  Check,
  Calendar,
  MapPin,
  Clock,
  Loader2,
  AlertCircle,
  ArrowRight,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { useToast } from '../components/ToastProvider';
import { bookingService } from '../services/bookingService';
import { extractApiError } from '../services/api';
import { formatReadableDate, formatTime12h } from '../utils/dateUtils';

const RTC_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function RemoteVideoTile({ peer }) {
  const videoRef = useRef(null);

  useEffect(() => {
    if (videoRef.current && peer.stream) {
      videoRef.current.srcObject = peer.stream;
    }
  }, [peer.stream]);

  return (
    <div className="relative aspect-video overflow-hidden rounded-2xl border border-slate-700 bg-slate-900">
      {peer.stream ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full items-center justify-center text-slate-400">
          <div className="text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-indigo-600/30 text-lg font-bold text-indigo-300">
              {peer.user?.name?.charAt(0)?.toUpperCase() || 'P'}
            </div>
            <p className="mt-2 text-xs text-slate-400">Connecting media...</p>
          </div>
        </div>
      )}

      <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-lg bg-slate-950/75 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm">
        <span>{peer.user?.name || 'Participant'}</span>
        {peer.user?.role && (
          <span className="rounded bg-indigo-500/30 px-1.5 py-0.5 text-[10px] text-indigo-200">
            {peer.user.role}
          </span>
        )}
        {peer.audioEnabled === false && (
          <MicOff className="h-3.5 w-3.5 text-rose-400" />
        )}
        {peer.videoEnabled === false && (
          <VideoOff className="h-3.5 w-3.5 text-amber-400" />
        )}
      </div>
    </div>
  );
}

export default function VideoMeetingPage() {
  const { meetingRoomId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { socket, connected } = useSocket();
  const toast = useToast();

  // Lobby state when user visits /meeting without a room code
  const [availableMeetings, setAvailableMeetings] = useState([]);
  const [loadingLobby, setLoadingLobby] = useState(false);
  const [roomCodeInput, setRoomCodeInput] = useState('');

  // Active meeting room metadata
  const [meetingBooking, setMeetingBooking] = useState(null);
  const [loadingRoom, setLoadingRoom] = useState(Boolean(meetingRoomId));
  const [roomError, setRoomError] = useState('');

  // Local media & call state
  const [inCall, setInCall] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [mediaNotice, setMediaNotice] = useState('');
  const [remotePeers, setRemotePeers] = useState({});
  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [showChat, setShowChat] = useState(true);
  const [copiedLink, setCopiedLink] = useState(false);

  const localVideoRef = useRef(null);
  const localStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const peersRef = useRef(new Map());

  const syncRemotePeersState = useCallback(() => {
    const next = {};
    for (const [socketId, entry] of peersRef.current.entries()) {
      next[socketId] = {
        socketId,
        user: entry.user,
        stream: entry.stream,
        audioEnabled: entry.audioEnabled,
        videoEnabled: entry.videoEnabled,
      };
    }
    setRemotePeers(next);
  }, []);

  const stopAllMediaAndPeers = useCallback(() => {
    if (socket && meetingRoomId) {
      socket.emit('webrtc:leave', { meetingId: meetingRoomId });
    }
    for (const [, entry] of peersRef.current.entries()) {
      try {
        entry.pc.close();
      } catch {
        // ignore close error
      }
    }
    peersRef.current.clear();
    setRemotePeers({});

    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
    setScreenSharing(false);
    setInCall(false);
  }, [socket, meetingRoomId]);

  // Fetch lobby meetings if no meetingRoomId is in route
  useEffect(() => {
    if (meetingRoomId) return;
    setLoadingLobby(true);
    bookingService
      .getMyBookings({ limit: 30 })
      .then((res) => {
        const active = (res.data || []).filter(
          (b) => b.approvalStatus === 'Approved' && b.meetingRoomId
        );
        setAvailableMeetings(active);
      })
      .catch(() => setAvailableMeetings([]))
      .finally(() => setLoadingLobby(false));
  }, [meetingRoomId]);

  // Fetch booking metadata for specific meetingRoomId
  useEffect(() => {
    if (!meetingRoomId) return;
    setLoadingRoom(true);
    setRoomError('');
    bookingService
      .getVideoMeetingRoom(meetingRoomId)
      .then((res) => setMeetingBooking(res.data))
      .catch((err) => setRoomError(extractApiError(err).message))
      .finally(() => setLoadingRoom(false));
  }, [meetingRoomId]);

  // Create RTCPeerConnection for a remote peer
  const createPeerConnection = useCallback(
    (remoteSocketId, remoteUser) => {
      const existing = peersRef.current.get(remoteSocketId);
      if (existing) return existing.pc;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      const entry = {
        pc,
        user: remoteUser || { name: 'Participant' },
        stream: null,
        audioEnabled: true,
        videoEnabled: true,
        pendingCandidates: [],
      };
      peersRef.current.set(remoteSocketId, entry);

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current);
        });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate && socket && meetingRoomId) {
          socket.emit('webrtc:ice-candidate', {
            meetingId: meetingRoomId,
            targetSocketId: remoteSocketId,
            candidate: event.candidate,
          });
        }
      };

      pc.ontrack = (event) => {
        const [remoteStream] = event.streams;
        if (remoteStream) {
          entry.stream = remoteStream;
          syncRemotePeersState();
        }
      };

      pc.onconnectionstatechange = () => {
        if (['failed', 'closed'].includes(pc.connectionState)) {
          peersRef.current.delete(remoteSocketId);
          syncRemotePeersState();
        }
      };

      syncRemotePeersState();
      return pc;
    },
    [socket, meetingRoomId, syncRemotePeersState]
  );

  // Join WebRTC call
  const handleJoinCall = async () => {
    if (!socket || !meetingRoomId) {
      toast.error('Real-time signaling connection is not ready yet.');
      return;
    }

    setMediaNotice('');
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });
        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
        setAudioEnabled(true);
        setVideoEnabled(true);
      } else {
        setMediaNotice(
          'Browser media devices are unavailable here. Joined in listen/chat-only mode.'
        );
      }
    } catch {
      // Fallback to audio-only, then listen-only so call still works smoothly
      try {
        const audioStream = await navigator.mediaDevices.getUserMedia({
          video: false,
          audio: true,
        });
        localStreamRef.current = audioStream;
        setAudioEnabled(true);
        setVideoEnabled(false);
        setMediaNotice(
          'Camera unavailable or denied. Joined with microphone audio only.'
        );
      } catch {
        setAudioEnabled(false);
        setVideoEnabled(false);
        setMediaNotice(
          'Camera and microphone permission denied or unavailable. Joined in listen/chat-only mode.'
        );
      }
    }

    setInCall(true);
    socket.emit('webrtc:join', {
      meetingId: meetingRoomId,
      user: {
        id: user?.id,
        name: user?.name || 'Participant',
        role: user?.role || 'Employee',
      },
    });
  };

  // Attach local stream whenever local video ref mounts
  useEffect(() => {
    if (inCall && localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
  }, [inCall]);

  // Wire Socket.IO WebRTC signaling listeners while inCall
  useEffect(() => {
    if (!socket || !inCall || !meetingRoomId) return;

    const onPeers = async ({ peers }) => {
      for (const peer of peers || []) {
        const pc = createPeerConnection(peer.socketId, peer.user);
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.emit('webrtc:offer', {
            meetingId: meetingRoomId,
            targetSocketId: peer.socketId,
            offer,
          });
        } catch {
          // ignore transient offer error
        }
      }
    };

    const onUserJoined = ({ socketId, user: joinedUser }) => {
      createPeerConnection(socketId, joinedUser);
      toast.info(`${joinedUser?.name || 'A participant'} joined the call.`);
    };

    const onOffer = async ({ fromSocketId, user: callerUser, offer }) => {
      const pc = createPeerConnection(fromSocketId, callerUser);
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        const entry = peersRef.current.get(fromSocketId);
        if (entry?.pendingCandidates?.length) {
          for (const candidate of entry.pendingCandidates) {
            await pc.addIceCandidate(new RTCIceCandidate(candidate));
          }
          entry.pendingCandidates = [];
        }
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('webrtc:answer', {
          meetingId: meetingRoomId,
          targetSocketId: fromSocketId,
          answer,
        });
      } catch {
        // ignore signaling race
      }
    };

    const onAnswer = async ({ fromSocketId, answer }) => {
      const entry = peersRef.current.get(fromSocketId);
      if (!entry) return;
      try {
        await entry.pc.setRemoteDescription(new RTCSessionDescription(answer));
        if (entry.pendingCandidates.length) {
          for (const candidate of entry.pendingCandidates) {
            await entry.pc.addIceCandidate(new RTCIceCandidate(candidate));
          }
          entry.pendingCandidates = [];
        }
      } catch {
        // ignore
      }
    };

    const onIceCandidate = async ({ fromSocketId, candidate }) => {
      const entry = peersRef.current.get(fromSocketId);
      if (!entry || !candidate) return;
      try {
        if (entry.pc.remoteDescription) {
          await entry.pc.addIceCandidate(new RTCIceCandidate(candidate));
        } else {
          entry.pendingCandidates.push(candidate);
        }
      } catch {
        // ignore
      }
    };

    const onMediaState = ({ socketId, audioEnabled: a, videoEnabled: v }) => {
      const entry = peersRef.current.get(socketId);
      if (!entry) return;
      entry.audioEnabled = a;
      entry.videoEnabled = v;
      syncRemotePeersState();
    };

    const onUserLeft = ({ socketId, user: leftUser }) => {
      const entry = peersRef.current.get(socketId);
      if (entry) {
        try {
          entry.pc.close();
        } catch {
          // ignore
        }
        peersRef.current.delete(socketId);
        syncRemotePeersState();
      }
      if (leftUser?.name) {
        toast.info(`${leftUser.name} left the video call.`);
      }
    };

    const onChat = (msg) => {
      setChatMessages((prev) => [...prev, msg]);
    };

    socket.on('webrtc:peers', onPeers);
    socket.on('webrtc:user-joined', onUserJoined);
    socket.on('webrtc:offer', onOffer);
    socket.on('webrtc:answer', onAnswer);
    socket.on('webrtc:ice-candidate', onIceCandidate);
    socket.on('webrtc:media-state', onMediaState);
    socket.on('webrtc:user-left', onUserLeft);
    socket.on('webrtc:chat', onChat);

    return () => {
      socket.off('webrtc:peers', onPeers);
      socket.off('webrtc:user-joined', onUserJoined);
      socket.off('webrtc:offer', onOffer);
      socket.off('webrtc:answer', onAnswer);
      socket.off('webrtc:ice-candidate', onIceCandidate);
      socket.off('webrtc:media-state', onMediaState);
      socket.off('webrtc:user-left', onUserLeft);
      socket.off('webrtc:chat', onChat);
    };
  }, [socket, inCall, meetingRoomId, createPeerConnection, syncRemotePeersState, toast]);

  // Cleanup on unmount or meeting switch
  useEffect(() => {
    return () => {
      stopAllMediaAndPeers();
    };
  }, [stopAllMediaAndPeers]);

  const toggleAudio = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !audioEnabled;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    setAudioEnabled(next);
    socket?.emit('webrtc:media-state', {
      meetingId: meetingRoomId,
      audioEnabled: next,
      videoEnabled,
    });
  };

  const toggleVideo = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !videoEnabled;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    setVideoEnabled(next);
    socket?.emit('webrtc:media-state', {
      meetingId: meetingRoomId,
      audioEnabled,
      videoEnabled: next,
    });
  };

  const toggleScreenShare = async () => {
    if (screenSharing) {
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
      const camTrack = localStreamRef.current?.getVideoTracks()?.[0] || null;
      for (const [, entry] of peersRef.current.entries()) {
        const sender = entry.pc
          .getSenders()
          .find((s) => s.track?.kind === 'video');
        if (sender && camTrack) {
          await sender.replaceTrack(camTrack);
        }
      }
      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      setScreenSharing(false);
      return;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      toast.error('Screen sharing is not supported by this browser.');
      return;
    }
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
      });
      const screenTrack = displayStream.getVideoTracks()[0];
      screenStreamRef.current = displayStream;

      for (const [, entry] of peersRef.current.entries()) {
        const sender = entry.pc
          .getSenders()
          .find((s) => s.track?.kind === 'video');
        if (sender) {
          await sender.replaceTrack(screenTrack);
        } else {
          entry.pc.addTrack(screenTrack, displayStream);
        }
      }
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = displayStream;
      }
      setScreenSharing(true);
      screenTrack.onended = () => {
        setScreenSharing(false);
        const camTrack = localStreamRef.current?.getVideoTracks()?.[0] || null;
        for (const [, entry] of peersRef.current.entries()) {
          const sender = entry.pc
            .getSenders()
            .find((s) => s.track?.kind === 'video');
          if (sender && camTrack) {
            sender.replaceTrack(camTrack).catch(() => {});
          }
        }
        if (localVideoRef.current && localStreamRef.current) {
          localVideoRef.current.srcObject = localStreamRef.current;
        }
      };
    } catch {
      toast.info('Screen share cancelled.');
    }
  };

  const handleSendChat = (e) => {
    e.preventDefault();
    if (!chatInput.trim() || !socket || !meetingRoomId) return;
    socket.emit('webrtc:chat', {
      meetingId: meetingRoomId,
      message: chatInput.trim(),
      senderName: user?.name || 'Participant',
    });
    setChatInput('');
  };

  const handleCopyInvite = () => {
    navigator.clipboard?.writeText(window.location.href);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
    toast.success('Video meeting URL copied.');
  };

  // --- LOBBY VIEW (/meeting without ID) ---
  if (!meetingRoomId) {
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Join a Video Conference by Room Code
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Enter your booking&apos;s meeting code or launch an approved meeting below
              </p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (roomCodeInput.trim()) {
                  navigate(`/meeting/${roomCodeInput.trim()}`);
                }
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={roomCodeInput}
                onChange={(e) => setRoomCodeInput(e.target.value)}
                placeholder="e.g., meet-a1b2c3d4e5"
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-indigo-500"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Join <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card">
          <h3 className="text-sm font-semibold text-slate-900">
            Your Approved Video Meetings
          </h3>
          {loadingLobby ? (
            <div className="mt-4 space-y-2">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-16 animate-pulse rounded-xl bg-slate-100" />
              ))}
            </div>
          ) : availableMeetings.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">
              No active approved meetings found. Book or accept a meeting invite first.
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
              {availableMeetings.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 p-4 hover:border-indigo-200"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {m.topic || m.purpose || m.roomName}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {m.venue || m.roomName} · {formatReadableDate(m.bookingDate)} ·{' '}
                      {formatTime12h(m.startTime)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(`/meeting/${m.meetingRoomId}`)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <Video className="h-3.5 w-3.5" />
                    Join Call
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (loadingRoom) {
    return (
      <div className="flex h-64 items-center justify-center rounded-2xl border border-slate-200/80 bg-white">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
      </div>
    );
  }

  if (roomError) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center">
        <AlertCircle className="mx-auto h-8 w-8 text-rose-600" />
        <h2 className="mt-2 text-base font-semibold text-rose-900">
          Unable to Enter Video Room
        </h2>
        <p className="mt-1 text-xs text-rose-700">{roomError}</p>
        <button
          type="button"
          onClick={() => navigate('/my-bookings')}
          className="mt-4 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
        >
          Back to My Bookings
        </button>
      </div>
    );
  }

  const peerList = Object.values(remotePeers);

  return (
    <div className="space-y-4">
      {/* Meeting Header Info Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-5 py-4 shadow-card">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
              <Video className="h-3.5 w-3.5" />
              WebRTC Video Room
            </span>
            <span className="font-mono text-xs text-slate-400">
              {meetingRoomId}
            </span>
          </div>
          <h2 className="mt-1 text-lg font-bold text-slate-900">
            {meetingBooking?.topic ||
              meetingBooking?.purpose ||
              meetingBooking?.roomName}
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-4 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-indigo-500" />
              {meetingBooking?.venue || meetingBooking?.roomName}
            </span>
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5 text-indigo-500" />
              {formatReadableDate(meetingBooking?.bookingDate)}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-indigo-500" />
              {formatTime12h(meetingBooking?.startTime)} –{' '}
              {formatTime12h(meetingBooking?.endTime)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyInvite}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {copiedLink ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copiedLink ? 'Copied' : 'Copy Link'}
          </button>
          <span
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium ${
              connected
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-amber-50 text-amber-700'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            {inCall ? `${peerList.length + 1} in call` : 'Ready'}
          </span>
        </div>
      </div>

      {mediaNotice && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-800">
          {mediaNotice}
        </div>
      )}

      {/* Stage & Chat */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className={showChat && inCall ? 'lg:col-span-8' : 'lg:col-span-12'}>
          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
            {!inCall ? (
              <div className="flex min-h-[340px] flex-col items-center justify-center text-center text-white">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-600/20 text-indigo-400">
                  <Video className="h-8 w-8" />
                </div>
                <h3 className="mt-4 text-lg font-semibold">
                  Ready to join as {user?.name}?
                </h3>
                <p className="mt-1 max-w-md text-xs text-slate-400">
                  Connects directly with meeting attendees via peer-to-peer WebRTC
                  audio, video, screen share, and live room chat.
                </p>
                <button
                  type="button"
                  onClick={handleJoinCall}
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                  <Video className="h-4 w-4" />
                  Join Video Conference
                </button>
              </div>
            ) : (
              <>
                <div
                  className={`grid gap-3 ${
                    peerList.length === 0
                      ? 'grid-cols-1'
                      : 'grid-cols-1 sm:grid-cols-2'
                  }`}
                >
                  {/* Local Video Tile */}
                  <div className="relative aspect-video overflow-hidden rounded-2xl border border-indigo-500/40 bg-slate-900">
                    {localStreamRef.current ? (
                      <video
                        ref={localVideoRef}
                        autoPlay
                        muted
                        playsInline
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-slate-400">
                        <div className="text-center">
                          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-indigo-600 text-lg font-bold text-white">
                            {user?.name?.charAt(0)?.toUpperCase() || 'U'}
                          </div>
                          <p className="mt-2 text-xs">Audio/Listen Mode</p>
                        </div>
                      </div>
                    )}
                    <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-lg bg-slate-950/75 px-2.5 py-1 text-xs font-medium text-white">
                      <span>{user?.name} (You)</span>
                      {screenSharing && (
                        <span className="rounded bg-emerald-500/30 px-1.5 py-0.5 text-[10px] text-emerald-200">
                          Sharing Screen
                        </span>
                      )}
                      {!audioEnabled && <MicOff className="h-3.5 w-3.5 text-rose-400" />}
                    </div>
                  </div>

                  {/* Remote Peer Tiles */}
                  {peerList.map((peer) => (
                    <RemoteVideoTile key={peer.socketId} peer={peer} />
                  ))}
                </div>

                {/* Call Controls Bar */}
                <div className="mt-4 flex flex-wrap items-center justify-center gap-3 border-t border-slate-800 pt-4">
                  <button
                    type="button"
                    onClick={toggleAudio}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors ${
                      audioEnabled
                        ? 'bg-slate-800 text-white hover:bg-slate-700'
                        : 'bg-rose-600 text-white hover:bg-rose-700'
                    }`}
                  >
                    {audioEnabled ? (
                      <Mic className="h-4 w-4" />
                    ) : (
                      <MicOff className="h-4 w-4" />
                    )}
                    {audioEnabled ? 'Mute' : 'Unmute'}
                  </button>

                  <button
                    type="button"
                    onClick={toggleVideo}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors ${
                      videoEnabled
                        ? 'bg-slate-800 text-white hover:bg-slate-700'
                        : 'bg-rose-600 text-white hover:bg-rose-700'
                    }`}
                  >
                    {videoEnabled ? (
                      <Video className="h-4 w-4" />
                    ) : (
                      <VideoOff className="h-4 w-4" />
                    )}
                    {videoEnabled ? 'Stop Video' : 'Start Video'}
                  </button>

                  <button
                    type="button"
                    onClick={toggleScreenShare}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors ${
                      screenSharing
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'bg-slate-800 text-white hover:bg-slate-700'
                    }`}
                  >
                    {screenSharing ? (
                      <MonitorOff className="h-4 w-4" />
                    ) : (
                      <MonitorUp className="h-4 w-4" />
                    )}
                    {screenSharing ? 'Stop Share' : 'Share Screen'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowChat((prev) => !prev)}
                    className="inline-flex items-center gap-2 rounded-xl bg-slate-800 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-700"
                  >
                    <MessageSquare className="h-4 w-4" />
                    Chat ({chatMessages.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      stopAllMediaAndPeers();
                      navigate('/my-bookings');
                    }}
                    className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-rose-700"
                  >
                    <PhoneOff className="h-4 w-4" />
                    Leave Call
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* In-Call Chat Panel */}
        {inCall && showChat && (
          <div className="flex h-[430px] flex-col rounded-2xl border border-slate-200/80 bg-white shadow-card lg:col-span-4">
            <div className="border-b border-slate-100 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Meeting Chat
              </h3>
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
              {chatMessages.length === 0 ? (
                <p className="text-center text-xs text-slate-400">
                  No messages yet. Say hello to your team!
                </p>
              ) : (
                chatMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className="rounded-xl bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {msg.senderName}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {new Date(msg.sentAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="mt-0.5 text-slate-700">{msg.message}</p>
                  </div>
                ))
              )}
            </div>
            <form
              onSubmit={handleSendChat}
              className="flex items-center gap-2 border-t border-slate-100 p-3"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Type a message..."
                className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-indigo-500"
              />
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 p-2 text-white hover:bg-indigo-700"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
