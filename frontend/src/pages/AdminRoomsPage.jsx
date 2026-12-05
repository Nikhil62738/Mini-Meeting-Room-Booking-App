import { useState, useEffect, useCallback } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Power,
  X,
  Loader2,
  Users,
  MapPin,
  Hash,
} from 'lucide-react';
import FacilityBadge, { ALL_FACILITIES } from '../components/FacilityBadge';
import { bookingService } from '../services/bookingService';
import { extractApiError } from '../services/api';
import { useToast } from '../components/ToastProvider';

const EMPTY_ROOM_FORM = {
  name: '',
  roomNumber: '',
  location: 'Building A',
  capacity: 8,
  floor: 'Floor 1',
  description: '',
  facilities: ['Wi-Fi', 'Whiteboard'],
  availabilityStatus: 'Available',
  imageUrl: '',
};

export default function AdminRoomsPage() {
  const toast = useToast();
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState(null);
  const [form, setForm] = useState(EMPTY_ROOM_FORM);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const fetchRooms = useCallback(async () => {
    setLoading(true);
    try {
      const res = await bookingService.getRooms({ includeInactive: 'true' });
      setRooms(res.data || []);
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchRooms();
  }, [fetchRooms]);

  const openCreateModal = () => {
    setEditingRoom(null);
    setForm(EMPTY_ROOM_FORM);
    setModalOpen(true);
  };

  const openEditModal = (room) => {
    setEditingRoom(room);
    setForm({
      name: room.name || '',
      roomNumber: room.roomNumber || '',
      location: room.location || '',
      capacity: room.capacity || 6,
      floor: room.floor || '',
      description: room.description || '',
      facilities: room.facilities || [],
      availabilityStatus: room.availabilityStatus || 'Available',
      imageUrl: room.imageUrl || '',
    });
    setModalOpen(true);
  };

  const toggleFacility = (facility) => {
    setForm((prev) => ({
      ...prev,
      facilities: prev.facilities.includes(facility)
        ? prev.facilities.filter((f) => f !== facility)
        : [...prev.facilities, facility],
    }));
  };

  const handleSaveRoom = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error('Room name is required.');
      return;
    }
    if (Number(form.capacity) < 1) {
      toast.error('Room capacity must be at least 1.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...form,
        name: form.name.trim(),
        capacity: Number(form.capacity),
      };
      if (editingRoom) {
        await bookingService.updateRoom(editingRoom.id, payload);
        toast.success(`Updated "${payload.name}" successfully.`);
      } else {
        await bookingService.createRoom(payload);
        toast.success(`Added room "${payload.name}".`);
      }
      setModalOpen(false);
      await fetchRooms();
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (room, nextStatus) => {
    try {
      await bookingService.updateRoomStatus(room.id, {
        availabilityStatus: nextStatus,
      });
      toast.success(`"${room.name}" marked as ${nextStatus}.`);
      await fetchRooms();
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  const handleDeleteRoom = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await bookingService.deleteRoom(deleteTarget.id);
      toast.success(`Deleted "${deleteTarget.name}".`);
      setDeleteTarget(null);
      await fetchRooms();
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Configured Meeting Rooms ({rooms.length})
          </h2>
          <p className="text-xs text-slate-500">
            Create rooms, update capacities, manage facilities, or toggle availability.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" />
          Add Meeting Room
        </button>
      </div>

      {loading ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-20 animate-pulse rounded-xl bg-slate-100" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {rooms.map((room) => (
            <div
              key={room.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-semibold text-slate-900">
                        {room.name}
                      </h3>
                      {room.roomNumber && (
                        <span className="inline-flex items-center gap-0.5 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700">
                          <Hash className="h-3 w-3" />
                          {room.roomNumber}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" />
                        {room.floor} · {room.location}
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                        <Users className="h-3.5 w-3.5" />
                        {room.capacity} seats
                      </span>
                    </p>
                  </div>

                  <select
                    value={room.availabilityStatus || 'Available'}
                    onChange={(e) => handleStatusChange(room, e.target.value)}
                    aria-label={`Availability status for ${room.name}`}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold outline-none ${
                      room.availabilityStatus === 'Available'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : room.availabilityStatus === 'Maintenance'
                        ? 'border-amber-200 bg-amber-50 text-amber-700'
                        : 'border-slate-200 bg-slate-100 text-slate-600'
                    }`}
                  >
                    <option value="Available">Available</option>
                    <option value="Maintenance">Maintenance</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>

                {room.description && (
                  <p className="mt-2.5 text-xs text-slate-600">
                    {room.description}
                  </p>
                )}

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {(room.facilities || []).map((f) => (
                    <FacilityBadge key={f} facility={f} />
                  ))}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() =>
                    handleStatusChange(
                      room,
                      room.isActive ? 'Inactive' : 'Available'
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Power className="h-3.5 w-3.5" />
                  {room.isActive ? 'Deactivate' : 'Activate'}
                </button>
                <button
                  type="button"
                  onClick={() => openEditModal(room)}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-600 hover:text-white"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit Room
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(room)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-600 hover:text-white"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit Room Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <h3 className="text-base font-semibold text-slate-900">
                {editingRoom ? `Edit ${editingRoom.name}` : 'Add New Meeting Room'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRoom} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Room Name *
                  </label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g., Innovation Lab"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Room Number
                  </label>
                  <input
                    type="text"
                    value={form.roomNumber}
                    onChange={(e) =>
                      setForm({ ...form, roomNumber: e.target.value })
                    }
                    placeholder="e.g., IL-401"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Capacity *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={form.capacity}
                    onChange={(e) =>
                      setForm({ ...form, capacity: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Floor
                  </label>
                  <input
                    type="text"
                    value={form.floor}
                    onChange={(e) =>
                      setForm({ ...form, floor: e.target.value })
                    }
                    placeholder="Floor 4"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Availability Status
                  </label>
                  <select
                    value={form.availabilityStatus}
                    onChange={(e) =>
                      setForm({ ...form, availabilityStatus: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  >
                    <option value="Available">Available</option>
                    <option value="Maintenance">Maintenance</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Location
                </label>
                <input
                  type="text"
                  value={form.location}
                  onChange={(e) =>
                    setForm({ ...form, location: e.target.value })
                  }
                  placeholder="Building B · North Wing"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                  placeholder="Describe seating layout and acoustic setup..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Room Image URL
                </label>
                <input
                  type="url"
                  value={form.imageUrl}
                  onChange={(e) =>
                    setForm({ ...form, imageUrl: e.target.value })
                  }
                  placeholder="https://..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="mb-2 block text-xs font-medium text-slate-700">
                  Facilities
                </label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {ALL_FACILITIES.map((facility) => {
                    const checked = form.facilities.includes(facility);
                    return (
                      <button
                        key={facility}
                        type="button"
                        onClick={() => toggleFacility(facility)}
                        className={`rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors ${
                          checked
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {checked ? '✓ ' : ''}
                        {facility}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {editingRoom ? 'Save Room Changes' : 'Create Room'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Room Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900">
              Delete &ldquo;{deleteTarget.name}&rdquo;?
            </h3>
            <p className="mt-1.5 text-xs text-slate-500">
              Rooms with upcoming active bookings cannot be deleted unless bookings are cancelled first.
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteRoom}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Delete Room
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

