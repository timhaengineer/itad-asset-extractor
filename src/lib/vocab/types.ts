import { normalizeName } from "./text";

/** Types in the same group don't conflict (SPEC §6, §9). */
export type TypeGroup = "portable" | "desktop" | "server" | "not_computer";

type TypeInfo = { group: TypeGroup; names: string[] };

/** The fixed list of asset types and how each is also written (SPEC §6). Keys are the names shown. */
export const ASSET_TYPES: Record<string, TypeInfo> = {
  Laptop: { group: "portable", names: ["laptop", "notebook", "ultrabook", "macbook"] },
  Desktop: { group: "desktop", names: ["desktop", "desktop pc", "pc", "tower", "sff", "small form factor"] },
  Workstation: { group: "desktop", names: ["workstation"] },
  Server: { group: "server", names: ["server", "rack server", "tower server", "blade"] },
  "Mini PC": { group: "desktop", names: ["mini pc", "nuc"] },
  "All-in-one": { group: "desktop", names: ["all in one", "aio"] },
  Tablet: { group: "portable", names: ["tablet", "2 in 1", "ipad"] },
  "Thin client": { group: "desktop", names: ["thin client"] },
  NAS: { group: "server", names: ["nas", "storage server", "network storage"] },
  Monitor: { group: "not_computer", names: ["monitor", "display", "screen"] },
  Keyboard: { group: "not_computer", names: ["keyboard"] },
  Mouse: { group: "not_computer", names: ["mouse"] },
  Dock: { group: "not_computer", names: ["dock", "docking station"] },
  Printer: { group: "not_computer", names: ["printer", "scanner", "mfp"] },
  Phone: { group: "not_computer", names: ["phone", "mobile", "iphone", "smartphone"] },
  Network: { group: "not_computer", names: ["network", "router", "switch", "firewall", "access point"] },
  Other: { group: "not_computer", names: ["ups", "projector", "tv", "headset", "webcam"] },
};

const BY_NAME = new Map<string, string>(
  Object.entries(ASSET_TYPES).flatMap(([type, info]) => [
    [normalizeName(type), type] as [string, string],
    ...info.names.map((n): [string, string] => [n, type]),
  ]),
);

/** The type a whole value names (`Notebook` → `Laptop`, `Desktop PC` → `Desktop`), or null. */
export function knownType(text: string): string | null {
  return BY_NAME.get(normalizeName(text)) ?? null;
}
