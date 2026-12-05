import {
  Projector,
  PenTool,
  Wifi,
  Snowflake,
  Video,
  Tv,
  Check,
} from 'lucide-react';

export const ALL_FACILITIES = [
  'Projector',
  'Whiteboard',
  'Wi-Fi',
  'Air Conditioning',
  'Video Conferencing',
  'Television',
];

const iconMap = {
  Projector: Projector,
  Whiteboard: PenTool,
  'Wi-Fi': Wifi,
  'Air Conditioning': Snowflake,
  'Video Conferencing': Video,
  Television: Tv,
};

export default function FacilityBadge({ facility }) {
  const Icon = iconMap[facility] || Check;
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-inset ring-slate-200/80">
      <Icon className="h-3 w-3 text-indigo-600" />
      {facility}
    </span>
  );
}

