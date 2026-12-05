import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  Users,
  MapPin,
  Hash,
  Eye,
  CalendarPlus,
  X,
  Building2,
  Clock,
} from 'lucide-react';
import FacilityBadge, { ALL_FACILITIES } from '../components/FacilityBadge';
import EmptyState from '../components/EmptyState';
import { bookingService } from '../services/bookingService';
import { extractApiError } from '../services/api';
import { useToast } from '../components/ToastProvider';
import {
  formatReadableDate,
  formatTime12h,
  getTodayDateString,
} from '../utils/dateUtils';

export default function RoomsCatalogPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const today = getTodayDateString();

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [minCapacity, setMinCapacity] = useState('');
  const [selectedFacilities, setSelectedFacilities] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);

  const [detailRoom, setDetailRoom] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(t);
  }, [search]);

  const fetchRooms = useCallback(async () => {
    setLoading(true);
    try {
      const res = await bookingService.getRooms({
        date: today,
        search: debouncedSearch,
        minCapacity,
        facilities: selectedFacilities,
      });
      setRooms(res.data || []);
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [today, debouncedSearch, minCapacity, selectedFacilities, toast]);

  useEffect(() => {
    fetchRooms();
  }, [fetchRooms]);

  const toggleFacility = (facility) => {
    setSelectedFacilities((prev) =>
      prev.includes(facility)
        ? prev.filter((f) => f !== facility)
        : [...prev, facility]
    );
  };

  const openRoomDetail = async (roomId) => {
    setDetailLoading(true);
    try {
      const res = await bookingService.getRoomById(roomId);
      setDetailRoom(res.data);
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setDetailLoading(false);
    }
  };

  const hasFilters = Boolean(
    search || minCapacity || selectedFacilities.length > 0
  );

  return (
    <div className="space-y-6">
      {/* Search & Filter Panel */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-6">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by room name, room number, floor, or location..."
              className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="md:col-span-4">
            <select
              value={minCapacity}
              onChange={(e) => setMinCapacity(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="">Any Capacity</option>
              <option value="4">4+ People</option>
              <option value="6">6+ People</option>
              <option value="10">10+ People</option>
              <option value="15">15+ People</option>
              <option value="20">20+ People</option>
            </select>
          </div>

          <div className="flex items-center justify-end md:col-span-2">
            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setDebouncedSearch('');
                  setMinCapacity('');
                  setSelectedFacilities([]);
                }}
                className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-slate-100 px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
              >
                <X className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Facility Filter Pills */}
        <div className="mt-4 border-t border-slate-100 pt-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Filter by Facilities
          </p>
          <div className="flex flex-wrap gap-2">
            {ALL_FACILITIES.map((facility) => {
              const active = selectedFacilities.includes(facility);
              return (
                <button
                  key={facility}
                  type="button"
                  onClick={() => toggleFacility(facility)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-all ${
                    active
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/50'
                  }`}
                >
                  {facility}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Rooms Grid */}
      {loading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-80 animate-pulse rounded-2xl border border-slate-200 bg-white"
            />
          ))}
        </div>
      ) : rooms.length === 0 ? (
        <EmptyState
          title="No rooms match your criteria"
          description="Try lowering the capacity filter or clearing facility selections."
          actionLabel="Clear Filters"
          onAction={() => {
            setSearch('');
            setDebouncedSearch('');
            setMinCapacity('');
            setSelectedFacilities([]);
          }}
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {rooms.map((room) => {
            const isMaintenance = room.availabilityStatus === 'Maintenance';
            const statusText = isMaintenance
              ? 'Maintenance'
              : room.isOccupiedNow
              ? 'Occupied Now'
              : 'Available';
            const badgeClass = isMaintenance
              ? 'bg-amber-50 text-amber-700 ring-amber-600/20'
              : room.isOccupiedNow
              ? 'bg-rose-50 text-rose-700 ring-rose-600/20'
              : 'bg-emerald-50 text-emerald-700 ring-emerald-600/20';

            return (
              <div
                key={room.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:shadow-card-hover"
              >
                {/* Room Image */}
                <div className="relative h-40 w-full bg-slate-100">
                  {room.imageUrl ? (
                    <img
                      src={room.imageUrl}
                      alt={room.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-indigo-50 to-slate-100 text-indigo-300">
                      <Building2 className="h-12 w-12" />
                    </div>
                  )}
                  <span
                    className={`absolute right-3 top-3 rounded-full px-2.5 py-1 text-xs font-semibold backdrop-blur-xs ring-1 ring-inset ${badgeClass}`}
                  >
                    {statusText}
                  </span>
                  {room.roomNumber && (
                    <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-lg bg-slate-900/75 px-2 py-1 text-[11px] font-semibold text-white">
                      <Hash className="h-3 w-3" />
                      {room.roomNumber}
                    </span>
                  )}
                </div>

                {/* Body */}
                <div className="flex flex-1 flex-col justify-between p-5">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-semibold text-slate-900">
                        {room.name}
                      </h3>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">
                        <Users className="h-3.5 w-3.5 text-slate-500" />
                        {room.capacity}
                      </span>
                    </div>

                    <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                      <MapPin className="h-3.5 w-3.5 text-slate-400" />
                      {room.floor} · {room.location}
                    </p>

                    {room.description && (
                      <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-600">
                        {room.description}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {(room.facilities || []).map((fac) => (
                        <FacilityBadge key={fac} facility={fac} />
                      ))}
                    </div>
                  </div>

                  <div className="mt-5 flex items-center gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => openRoomDetail(room.id)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Details
                    </button>
                    <button
                      type="button"
                      disabled={isMaintenance}
                      onClick={() =>
                        navigate(`/book?room=${encodeURIComponent(room.name)}`)
                      }
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" />
                      Book Room
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Complete Room Details Modal */}
      {(detailRoom || detailLoading) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl">
            {detailLoading ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Loading room details...
              </div>
            ) : (
              <>
                {detailRoom.imageUrl && (
                  <div className="relative h-52 w-full bg-slate-100">
                    <img
                      src={detailRoom.imageUrl}
                      alt={detailRoom.name}
                      className="h-full w-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setDetailRoom(null)}
                      className="absolute right-3 top-3 rounded-full bg-white/90 p-2 text-slate-700 shadow-sm hover:bg-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}
                <div className="p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-xl font-bold text-slate-900">
                          {detailRoom.name}
                        </h2>
                        {detailRoom.roomNumber && (
                          <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                            {detailRoom.roomNumber}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-sm text-slate-500">
                        {detailRoom.floor} · {detailRoom.location} · Capacity:{' '}
                        <strong>{detailRoom.capacity} people</strong>
                      </p>
                    </div>
                    {!detailRoom.imageUrl && (
                      <button
                        type="button"
                        onClick={() => setDetailRoom(null)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {detailRoom.description && (
                    <p className="mt-4 text-sm leading-relaxed text-slate-600">
                      {detailRoom.description}
                    </p>
                  )}

                  <div className="mt-5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Available Facilities
                    </h3>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {(detailRoom.facilities || []).map((fac) => (
                        <FacilityBadge key={fac} facility={fac} />
                      ))}
                    </div>
                  </div>

                  <div className="mt-6">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                      <Clock className="h-3.5 w-3.5" />
                      Upcoming Reservations ({detailRoom.upcomingBookings?.length || 0})
                    </h3>
                    {detailRoom.upcomingBookings?.length > 0 ? (
                      <div className="mt-2 space-y-2">
                        {detailRoom.upcomingBookings.map((b) => (
                          <div
                            key={b.id}
                            className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2 text-xs"
                          >
                            <span className="font-medium text-slate-800">
                              {formatReadableDate(b.bookingDate)} ·{' '}
                              {formatTime12h(b.startTime)} –{' '}
                              {formatTime12h(b.endTime)}
                            </span>
                            <span className="text-slate-500">{b.userName}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-slate-500">
                        No upcoming reservations scheduled for this room.
                      </p>
                    )}
                  </div>

                  <div className="mt-6 flex justify-end gap-2.5 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => setDetailRoom(null)}
                      className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
                    >
                      Close
                    </button>
                    <button
                      type="button"
                      disabled={detailRoom.availabilityStatus === 'Maintenance'}
                      onClick={() => {
                        const name = detailRoom.name;
                        setDetailRoom(null);
                        navigate(`/book?room=${encodeURIComponent(name)}`);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <CalendarPlus className="h-4 w-4" />
                      Book This Room
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

