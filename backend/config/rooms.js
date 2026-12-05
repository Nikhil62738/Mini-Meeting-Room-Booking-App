/**
 * Central room configuration and canonical facility list.
 */
const ROOM_FACILITIES = [
  'Projector',
  'Whiteboard',
  'Wi-Fi',
  'Air Conditioning',
  'Video Conferencing',
  'Television',
];

const ROOM_STATUSES = ['Available', 'Maintenance', 'Inactive'];

const DEFAULT_ROOMS = [
  {
    name: 'Conference Room A',
    roomNumber: 'CR-201',
    location: 'Building A · East Wing',
    capacity: 12,
    floor: 'Floor 2',
    description:
      'Glass-walled flagship conference room ideal for sprint reviews, client demos, and cross-functional planning sessions.',
    facilities: [
      'Projector',
      'Whiteboard',
      'Wi-Fi',
      'Air Conditioning',
      'Video Conferencing',
    ],
    amenities: [
      'Projector',
      'Whiteboard',
      'Wi-Fi',
      'Air Conditioning',
      'Video Conferencing',
    ],
    availabilityStatus: 'Available',
    isActive: true,
    imageUrl:
      'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=900&q=80',
    accentColor: 'indigo',
  },
  {
    name: 'Conference Room B',
    roomNumber: 'CR-202',
    location: 'Building A · West Wing',
    capacity: 10,
    floor: 'Floor 2',
    description:
      'Bright collaborative room fitted with dual-feed presentation display and acoustic wall paneling.',
    facilities: ['Whiteboard', 'Wi-Fi', 'Air Conditioning', 'Television'],
    amenities: ['Whiteboard', 'Wi-Fi', 'Air Conditioning', 'Television'],
    availabilityStatus: 'Available',
    isActive: true,
    imageUrl:
      'https://images.unsplash.com/photo-1497366811353-6870744d04b2?auto=format&fit=crop&w=900&q=80',
    accentColor: 'blue',
  },
  {
    name: 'Meeting Room 1',
    roomNumber: 'MR-101',
    location: 'Building A · North Hub',
    capacity: 6,
    floor: 'Floor 1',
    description:
      'Focused huddle room designed for daily stand-ups, 1-on-1 interviews, and quick product syncs.',
    facilities: ['Whiteboard', 'Wi-Fi', 'Air Conditioning', 'Television'],
    amenities: ['Whiteboard', 'Wi-Fi', 'Air Conditioning', 'Television'],
    availabilityStatus: 'Available',
    isActive: true,
    imageUrl:
      'https://images.unsplash.com/photo-1517502884422-41eaead166d4?auto=format&fit=crop&w=900&q=80',
    accentColor: 'emerald',
  },
  {
    name: 'Meeting Room 2',
    roomNumber: 'MR-102',
    location: 'Building A · South Hub',
    capacity: 6,
    floor: 'Floor 1',
    description:
      'Quiet discussion space with high-speed Wi-Fi and video conferencing bar for hybrid team calls.',
    facilities: ['Wi-Fi', 'Air Conditioning', 'Video Conferencing', 'Whiteboard'],
    amenities: ['Wi-Fi', 'Air Conditioning', 'Video Conferencing', 'Whiteboard'],
    availabilityStatus: 'Available',
    isActive: true,
    imageUrl:
      'https://images.unsplash.com/photo-1577412647305-991150c7d163?auto=format&fit=crop&w=900&q=80',
    accentColor: 'violet',
  },
  {
    name: 'Board Room',
    roomNumber: 'BR-301',
    location: 'Building A · Executive Suite',
    capacity: 20,
    floor: 'Floor 3',
    description:
      'Executive boardroom equipped with full AV suite, projector, smart TVs, and ergonomic seating for townhalls and leadership reviews.',
    facilities: [
      'Projector',
      'Whiteboard',
      'Wi-Fi',
      'Air Conditioning',
      'Video Conferencing',
      'Television',
    ],
    amenities: [
      'Projector',
      'Whiteboard',
      'Wi-Fi',
      'Air Conditioning',
      'Video Conferencing',
      'Television',
    ],
    availabilityStatus: 'Available',
    isActive: true,
    imageUrl:
      'https://images.unsplash.com/photo-1431540015161-0bf868a2d407?auto=format&fit=crop&w=900&q=80',
    accentColor: 'amber',
  },
];

module.exports = {
  DEFAULT_ROOMS,
  ROOM_FACILITIES,
  ROOM_STATUSES,
};
