/** Small line icons for amenities on the booking websites. Unknown amenities get a tick. */
const P: [RegExp, React.ReactNode][] = [
  [/wi-?fi|internet|wireless/i, <><path d="M2.5 9a14 14 0 0 1 19 0" /><path d="M5.5 12.5a9.5 9.5 0 0 1 13 0" /><path d="M8.7 16a5 5 0 0 1 6.6 0" /><circle cx="12" cy="19.2" r=".9" fill="currentColor" /></>],
  [/kitchen|oven|hob|microwave|toaster|kettle|coffee/i, <><path d="M7 3v8a2 2 0 0 0 2 2v8M7 3v5M10 3v5M7 8h3" /><path d="M17 3c-1.7 1-2.5 3-2.5 6s1 4 2.5 4v8" /></>],
  [/washing|washer|dryer|iron/i, <><rect x="4" y="3" width="16" height="18" rx="2.5" /><circle cx="12" cy="13" r="4.5" /><path d="M7.5 6.5h.01M10.5 6.5h3" /></>],
  [/pets?/i, <><circle cx="6" cy="10" r="1.8" /><circle cx="10" cy="6" r="1.8" /><circle cx="14" cy="6" r="1.8" /><circle cx="18" cy="10" r="1.8" /><path d="M8.5 17.5c0-2.5 1.6-4.5 3.5-4.5s3.5 2 3.5 4.5c0 1.6-1.3 2.5-3.5 2.5s-3.5-.9-3.5-2.5z" /></>],
  [/\btv\b|streaming|netflix/i, <><rect x="3" y="5" width="18" height="12" rx="2" /><path d="M8 21h8M12 17v4" /></>],
  [/parking|ev charger/i, <><rect x="4" y="3" width="16" height="18" rx="3" /><path d="M10 17V8h3a2.5 2.5 0 0 1 0 5h-3" /></>],
  [/air condition/i, <><path d="M12 2v20M4.5 6.5l15 11M19.5 6.5l-15 11" /><path d="M9.5 3.5 12 6l2.5-2.5M9.5 20.5 12 18l2.5 2.5" /></>],
  [/heating|fire|boiler/i, <path d="M12 21c-3.5 0-6-2.4-6-5.6 0-3.6 3-5.4 3.6-9.4 2.3 1.4 3 3.4 3 5 1-.6 1.6-1.7 1.8-3C17 9.6 18 12.4 18 15.4 18 18.6 15.5 21 12 21z" />],
  [/pool|hot tub|jacuzzi/i, <><path d="M2.5 17c1.6 0 1.6 1.2 3.2 1.2S7.3 17 8.9 17s1.6 1.2 3.1 1.2S13.6 17 15.2 17s1.6 1.2 3.2 1.2S20 17 21.5 17" /><path d="M8 14V5a2 2 0 0 1 4 0M16 14V5a2 2 0 0 0-4 0M8 9h8" /></>],
  [/gym|fitness/i, <path d="M3 12h18M6 8v8M3.5 9.5v5M18 8v8M20.5 9.5v5" />],
  [/workspace|desk/i, <><rect x="4" y="5" width="16" height="10" rx="1.5" /><path d="M2 19h20" /></>],
  [/smoke|carbon|alarm|extinguisher|first aid/i, <><path d="M12 3 4 6v6c0 4.6 3.4 8 8 9 4.6-1 8-4.4 8-9V6z" /><path d="m9 12 2 2 4-4" /></>],
  [/garden|balcony|terrace|patio|bbq/i, <><path d="M12 21v-7" /><path d="M12 14c-4 0-6.5-2.6-6.5-6A6.5 6.5 0 0 1 12 3a6.5 6.5 0 0 1 6.5 5c0 3.4-2.5 6-6.5 6z" /></>],
  [/linen|towel|toiletr|cot|crib|bed/i, <><path d="M3 19V7M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6" /><circle cx="7" cy="11.5" r="1.8" /></>],
  [/lift|elevator|step-free/i, <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="m9.5 9 2.5-2.5L14.5 9M9.5 15l2.5 2.5 2.5-2.5" /></>],
];
export function AmenityIcon({ name, size = 26 }: { name: string; size?: number }) {
  const hit = P.find(([re]) => re.test(name))?.[1] ?? <path d="m5 12.5 4.5 4.5L19 7.5" />;
  return <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{hit}</svg>;
}
