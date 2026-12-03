/**
 * The guest issue picker: areas of the home, the problems guests usually have in each, and safe things to try first.
 * Each problem files under one of the team's categories (CATEGORIES in ./categories), so the queue is unchanged.
 * Change wording or add problems here; the guest page and report form follow.
 */

export type Level = "emergency" | "urgent";
export type Problem = {
  key: string;
  label: string;
  /** Files under this category instead of the area's. */
  category?: string;
  level?: Level;
  /** Safe things a guest can try before the team is called. */
  tips?: string[];
  /** For emergencies: what to do right now, before anything else. */
  safety?: string[];
};
export type Area = { key: string; tint: string; label: string; category: string; icon: string; problems: Problem[] };

const other = (what: string): Problem => ({ key: "other", label: `Something else ${what}` });

export const AREAS: Area[] = [
  {
    key: "wifi", tint: "#0a84ff", label: "Wi-Fi & internet", category: "Wi-Fi & TV",
    icon: "M5 12.5a10 10 0 0 1 14 0M8 15.5a6 6 0 0 1 8 0M2 9.5a14.5 14.5 0 0 1 20 0M12 19h.01",
    problems: [
      { key: "no-signal", label: "No Wi-Fi network showing", tips: ["Find the router. Its lights should be on. If they're all off, check it's plugged in and switched on at the wall.", "Switch the router off at the wall, wait 30 seconds, then switch it back on.", "Give it 3 minutes to start up, then look for the network again."] },
      { key: "password", label: "Can't find the network name or password", tips: ["Check the welcome book or house manual, often near the front door or in a kitchen drawer.", "The name and password are usually printed on a sticker on the router itself."] },
      { key: "no-internet", label: "Connected, but no internet", tips: ["Turn Wi-Fi off and on again on your phone.", "Forget the network on your phone and join it again with the password.", "Switch the router off at the wall for 30 seconds, then on again. Wait 3 minutes."] },
      { key: "slow", label: "Very slow or keeps dropping", tips: ["Move closer to the router, or into the same room, and try again.", "Restart the router: off at the wall for 30 seconds, then on. Wait 3 minutes."] },
      other("with the Wi-Fi"),
    ],
  },
  {
    key: "tv", tint: "#5e5ce6", label: "TV & entertainment", category: "Wi-Fi & TV",
    icon: "M3.5 7.5h17v11h-17zM8.5 3.5l3.5 4 3.5-4",
    problems: [
      { key: "wont-turn-on", label: "TV won't turn on", tips: ["Check it's switched on at the wall socket.", "Press the power button on the TV itself (usually underneath or on the back, bottom right).", "Try new batteries in the remote, if there are spares."] },
      { key: "no-signal", label: "\"No signal\" or a blank screen", tips: ["Press the Source or Input button on the remote and choose each HDMI option in turn.", "Check the cables at the back of the TV are pushed in firmly."] },
      { key: "remote", label: "Remote not working", tips: ["Check there's no tab or film over the batteries, and try swapping them round.", "Point it straight at the TV, a little closer."] },
      { key: "apps", label: "Netflix or other apps not working", tips: ["Check the Wi-Fi is working on your phone first.", "Close the app and open it again, or switch the TV off at the wall for 30 seconds."] },
      { key: "sound", label: "No sound", tips: ["Press Mute and Volume up on the remote.", "If there's a soundbar, check it's on and set to the TV input."] },
      other("with the TV"),
    ],
  },
  {
    key: "heating", tint: "#ff6b2c", label: "Heating & hot water", category: "Heating & cooling",
    icon: "M12 3.5v10M9.5 6.5V14a3.5 3.5 0 1 0 5 0V6.5a2.5 2.5 0 0 0-5 0z",
    problems: [
      { key: "no-heating", label: "No heating", tips: ["Check the thermostat is set higher than the room temperature, e.g. 21°C.", "Check the heating timer or programme is on (some boilers have a separate heating dial).", "Look at the boiler's pressure gauge: it should read between 1 and 1.5."] },
      { key: "no-hot-water", label: "No hot water", tips: ["Run the hot tap for a full minute. Some homes take a while to warm up.", "Check the boiler display for a flame symbol or fault light, and that it's switched on at the wall."] },
      { key: "radiator", label: "One radiator stays cold", tips: ["Turn the valve on the side of the radiator up to its highest number.", "Give it 20 minutes after the heating comes on."] },
      { key: "boiler-fault", label: "Boiler showing an error or flashing light", level: "urgent", tips: ["Note the code or light shown on the display. A photo helps the team.", "Press the reset button once (if there is one) and wait 5 minutes. Don't keep pressing it."] },
      { key: "too-hot", label: "Too hot, can't turn it down", tips: ["Turn the thermostat down and the radiator valves to a lower number."] },
      { key: "aircon", label: "Air conditioning not working", tips: ["Check the remote has batteries and is set to Cool, not Fan or Heat.", "Close windows and doors, and give it 10 minutes."] },
      other("with heating or hot water"),
    ],
  },
  {
    key: "kitchen", tint: "#f59e0b", label: "Kitchen & appliances", category: "Appliances",
    icon: "M5 10h14v9.5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1zM4 10h16M9 6.5l1-3h4l1 3",
    problems: [
      { key: "oven-hob", label: "Oven or hob not working", tips: ["Check the switch on the wall next to the cooker is on (often a large red switch).", "Some ovens need the clock set before they'll heat. Try pressing the clock or Auto button."] },
      { key: "fridge", label: "Fridge or freezer not cold", tips: ["Check it's plugged in and the light comes on when you open it.", "Check the temperature dial isn't on 0 or Off, and the door closes fully."] },
      { key: "dishwasher", label: "Dishwasher not working", tips: ["Close the door firmly until it clicks.", "Check the water tap under the sink is turned on.", "Some have a child lock: hold the button with a key symbol for 3 seconds."] },
      { key: "washing-machine", label: "Washing machine or dryer not working", tips: ["The door often stays locked for 2 to 3 minutes after a wash. Wait, then try again.", "Check the tap behind or under it is turned on, and it's switched on at the wall."] },
      { key: "microwave", label: "Microwave not working", tips: ["Close the door firmly and check it's switched on at the wall."] },
      { key: "small", label: "Kettle, toaster or coffee machine", tips: ["Try a different socket.", "For coffee machines, check the water tank is full and pushed in properly."] },
      other("in the kitchen"),
    ],
  },
  {
    key: "bathroom", tint: "#14a3c7", label: "Bathroom & toilet", category: "Plumbing",
    icon: "M4 12h16v2a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM6 12V5.5a2 2 0 0 1 4 0M8 19l-1 2M16 19l1 2",
    problems: [
      { key: "wont-flush", label: "Toilet won't flush", tips: ["Lift the cistern lid and check the chain or lever is connected to the flush.", "Press the flush firmly and hold it for a second."] },
      { key: "blocked", label: "Toilet blocked or overflowing", level: "urgent", tips: ["Don't flush again. That can make it overflow.", "If there's a plunger, use it firmly for a minute.", "If it's overflowing, turn the small valve on the pipe behind the toilet clockwise to stop the water."] },
      { key: "seat", label: "Toilet seat loose or broken" },
      { key: "running", label: "Toilet keeps running or refilling", tips: ["Press and release the flush again. Sometimes the button sticks.", "Lift the cistern lid and check nothing is stopping the float or flap moving."] },
      { key: "shower", label: "Shower too cold or low pressure", tips: ["Run it on full hot for 2 minutes first.", "If it's an electric shower, check its pull-cord or wall switch is on.", "Check the boiler has hot water from a kitchen tap."] },
      { key: "drain", label: "Shower, bath or sink drain blocked", tips: ["Clear any hair you can see from the plughole.", "Pour a kettle of hot (not boiling) water down slowly."] },
      { key: "tap", label: "Tap leaking or dripping", tips: ["Turn the tap off firmly, but don't force it."] },
      { key: "fan", label: "Extractor fan or bathroom light", tips: ["Some fans only run while the light is on, or for a few minutes after."] },
      other("in the bathroom"),
    ],
  },
  {
    key: "leaks", tint: "#2f6fed", label: "Leaks, water & damp", category: "Plumbing",
    icon: "M12 3.5c3 4 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 3-7 6-11z",
    problems: [
      { key: "burst", label: "Water pouring out, or a burst pipe", level: "emergency",
        safety: ["Turn off the water at the stopcock. It's often under the kitchen sink. Turn it clockwise.", "Keep away from sockets and switches near the water. If water is near the electrics, switch off at the fuse box only if it's dry where you stand.", "Move valuables and electricals off the floor."] },
      { key: "ceiling", label: "Water coming through the ceiling", level: "urgent", tips: ["Put a bowl or bucket under the drip and move things out of the way.", "Don't use lights or sockets in that area if water is near them."] },
      { key: "no-water", label: "No water from any tap", level: "urgent", tips: ["Check the stopcock (often under the kitchen sink) is turned fully anticlockwise."] },
      { key: "damp", label: "Damp, mould or a musty smell" },
      other("with water"),
    ],
  },
  {
    key: "power", tint: "#e8a100", label: "Power & lights", category: "Electrical",
    icon: "M13 3 5 13.5h6l-1 7.5 8-10.5h-6z",
    problems: [
      { key: "no-power", label: "No power anywhere", level: "urgent", tips: ["Find the fuse box (often in a hallway cupboard or under the stairs).", "If a switch has flipped down, unplug everything you've just used, then push the switch back up.", "If it keeps tripping, leave it off and tell us what was plugged in."] },
      { key: "some", label: "Some sockets or lights not working", tips: ["Check the fuse box for a switch that has flipped down and push it back up.", "Try the appliance in a different socket."] },
      { key: "bulb", label: "A light bulb has gone" },
      { key: "sparks", label: "Sparks, burning smell or scorch marks", level: "emergency",
        safety: ["Don't touch it. Switch off the power at the fuse box if you can do so safely.", "If there's any fire or smoke, get everyone out and call 999."] },
      other("with power or lights"),
    ],
  },
  {
    key: "access", tint: "#8d6e4c", label: "Doors, locks & keys", category: "Doors & locks",
    icon: "M14.5 9.5a4 4 0 1 1-1.2-2.8M13.3 6.7 20 13.5l-2 2-1.5-1.5-1.5 1.5-1.5-1.5",
    problems: [
      { key: "locked-out", label: "Locked out or can't get in", level: "urgent", tips: ["Check your check-in message for the door code or key safe details.", "For smart locks, make sure you're using the code for today's date."] },
      { key: "key-safe", label: "Key safe or smart lock not working", level: "urgent", tips: ["Enter the code slowly, then push the lever or handle firmly.", "Some smart locks need you to press the lock or tick button first to wake them."] },
      { key: "wont-lock", label: "Door won't lock", tips: ["Lift the handle fully upwards before turning the key."] },
      { key: "lost-keys", label: "Lost or broken keys" },
      { key: "window", label: "Window won't close or lock" },
      other("with doors or keys"),
    ],
  },
  {
    key: "safety", tint: "#ff3b30", label: "Safety & alarms", category: "Other",
    icon: "M12 3.5 4.5 6.5v5c0 4.5 3.2 8 7.5 9 4.3-1 7.5-4.5 7.5-9v-5z",
    problems: [
      { key: "gas", label: "Smell of gas", category: "Heating & cooling", level: "emergency",
        safety: ["Don't use light switches, flames or anything electrical.", "Open doors and windows, and turn the gas off at the meter if you can.", "Leave the property and call the National Gas Emergency line: 0800 111 999."] },
      { key: "co", label: "Carbon monoxide alarm going off", category: "Heating & cooling", level: "emergency",
        safety: ["Get everyone outside into fresh air now.", "Call the National Gas Emergency line: 0800 111 999. If anyone feels unwell, call 999."] },
      { key: "fire-alarm", label: "Smoke or fire alarm going off", category: "Electrical", level: "emergency",
        safety: ["If there's fire or smoke you can't explain, get everyone out and call 999.", "If it's from cooking, open the windows and fan the air near the alarm until it stops."] },
      { key: "chirp", label: "Smoke alarm beeping every minute", category: "Electrical", tips: ["A single beep every minute or so usually means its battery is low. It isn't an emergency."] },
      { key: "unsafe", label: "Something feels unsafe" },
      other("about safety"),
    ],
  },
  {
    key: "furniture", tint: "#a95fd6", label: "Beds & furniture", category: "Other",
    icon: "M3.5 18v-7.5h17V18M3.5 14.5h17M6.5 10.5V8a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 12.5 8v2.5",
    problems: [
      { key: "bed", label: "Bed broken or uncomfortable" },
      { key: "sofa", label: "Sofa, chair or table broken" },
      { key: "blinds", label: "Blinds or curtains broken" },
      { key: "linen", label: "Missing bedding or towels", tips: ["Check the wardrobes and the cupboard above or near the boiler. Spares are often kept there."] },
      other("with the furniture"),
    ],
  },
  {
    key: "cleaning", tint: "#2fb55a", label: "Cleaning & supplies", category: "Other",
    icon: "M11 3.5 12.6 8l4.4 1.6-4.4 1.6L11 15.5l-1.6-4.3L5 9.6 9.4 8zM18 4.5h.01M17 16l1 2.5 2.5 1-2.5 1L17 23",
    problems: [
      { key: "not-clean", label: "Wasn't clean when I arrived" },
      { key: "supplies", label: "Run out of supplies", tips: ["Have a look under the sink and in the hallway cupboards first. Spare toilet roll, soap and bin bags are often kept there."] },
      { key: "bins", label: "Bins full, or which bin to use" },
      { key: "pests", label: "Insects, mice or other pests" },
      other("about cleaning"),
    ],
  },
  {
    key: "outdoor", tint: "#0f9d76", label: "Outdoors, hot tub & parking", category: "Other",
    icon: "M4 20.5h16M7 20.5V13M17 20.5V10M12 20.5V6.5M9 9.5l3-3 3 3",
    problems: [
      { key: "hot-tub", label: "Hot tub not heating or working", tips: ["Check the lid is fully on: hot tubs heat slowly with the lid off.", "Check the control panel for an error code and take a photo of it."] },
      { key: "outside-lights", label: "Garden or outside lights" },
      { key: "parking", label: "Parking, gate or garage problem" },
      other("outside"),
    ],
  },
  { key: "other", tint: "#6b7280", label: "Something else", category: "Other", icon: "M4.5 18.5V6a1.5 1.5 0 0 1 1.5-1.5h12A1.5 1.5 0 0 1 19.5 6v8.5A1.5 1.5 0 0 1 18 16H8z", problems: [] },
];

export const areaByKey = (k: string) => AREAS.find((a) => a.key === k);
export const categoryFor = (a: Area, p?: Problem) => p?.category ?? a.category;

/** Icon and colour for each of the team's categories, for the queue. */
const CATEGORY_AREA: Record<string, string> = { Plumbing: "bathroom", Electrical: "power", "Heating & cooling": "heating", Appliances: "kitchen", "Wi-Fi & TV": "wifi", "Doors & locks": "access", Other: "other" };
export const categoryLook = (c: string) => areaByKey(CATEGORY_AREA[c] ?? "other") ?? AREAS[AREAS.length - 1];
