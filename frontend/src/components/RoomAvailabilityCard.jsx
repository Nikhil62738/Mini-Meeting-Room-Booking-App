import { Users, MapPin, ArrowRight, Clock } from 'lucide-react';
import { formatTime12h } from '../utils/dateUtils';

export default function RoomAvailabilityCard({ room, onBook }) {
  const isMaintenance = room.availabilityStatus === 'Maintenance';
  const isOccupied = room.isOccupiedNow;
  const bookedSlots = room.bookedSlots || [];
  const facilities = room.facilities || room.amenities || [];

  return (
    <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:shadow-card-hover">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              {room.name}
            </h3>
            <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
              <MapPin className="h-3.5 w-3.5 text-slate-400" />
              {room.floor}
              {room.roomNumber ? ` · ${room.roomNumber}` : ''}
            </p>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${
              isMaintenance
                ? 'bg-amber-50 text-amber-700 ring-amber-600/20'
                : isOccupied
                ? 'bg-rose-50 text-rose-700 ring-rose-600/20'
                : 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isMaintenance
                  ? 'bg-amber-500'
                  : isOccupied
                  ? 'bg-rose-500'
                  : 'bg-emerald-500'
              }`}
            />
            {isMaintenance ? 'Maintenance' : isOccupied ? 'Occupied' : 'Available'}
          </span>
        </div>

        <div className="mt-3 flex items-center gap-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 font-medium">
            <Users className="h-3.5 w-3.5 text-slate-500" />
            {room.capacity} seats
          </span>
          <span className="inline-flex items-center gap-1 text-slate-500">
            <Clock className="h-3.5 w-3.5 text-slate-400" />
            {bookedSlots.length} {bookedSlots.length === 1 ? 'booking' : 'bookings'} today
          </span>
        </div>

        {facilities.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {facilities.slice(0, 3).map((amenity) => (
              <span
                key={amenity}
                className="rounded-md bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-inset ring-slate-200/70"
              >
                {amenity}
              </span>
            ))}
            {facilities.length > 3 && (
              <span className="rounded-md bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                +{facilities.length - 3}
              </span>
            )}
          </div>
        )}

        {bookedSlots.length > 0 && (
          <div className="mt-3 rounded-xl bg-slate-50 p-2.5">
            <p className="text-[11px] font-medium text-slate-500">
              Today&apos;s reserved slots
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {bookedSlots.slice(0, 3).map((slot) => (
                <span
                  key={slot.id}
                  className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 shadow-2xs ring-1 ring-slate-200"
                >
                  {formatTime12h(slot.startTime)} – {formatTime12h(slot.endTime)}
                </span>
              ))}
              {bookedSlots.length > 3 && (
                <span className="text-[11px] font-medium text-slate-500">
                  +{bookedSlots.length - 3} more
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      <button
        type="button"
        disabled={isMaintenance}
        onClick={() => onBook(room.name)}
        className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span>{isMaintenance ? 'Unavailable' : `Book ${room.name}`}</span>
        <ArrowRight className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

