import { normalizeName } from "./text";

/** Known brands and the ways they are written (SPEC §6). Keys are the names shown. */
const BRANDS: Record<string, string[]> = {
  Dell: ["dell", "dell inc", "dell technologies", "dell computer"],
  HP: ["hp", "hp inc", "hewlett packard", "hewlett packard inc"],
  HPE: ["hpe", "hewlett packard enterprise"],
  Lenovo: ["lenovo"],
  Apple: ["apple", "apple inc", "apple computer"],
  Microsoft: ["microsoft", "microsoft corporation", "microsoft corp"],
  ASUS: ["asus", "asustek"],
  Acer: ["acer"],
  Intel: ["intel"],
  Samsung: ["samsung"],
  Toshiba: ["toshiba"],
  Dynabook: ["dynabook"],
  Fujitsu: ["fujitsu"],
  Panasonic: ["panasonic"],
  Synology: ["synology"],
  QNAP: ["qnap"],
  Supermicro: ["supermicro"],
  Cisco: ["cisco"],
  Logitech: ["logitech"],
  LG: ["lg"],
  BenQ: ["benq"],
  MSI: ["msi"],
  Gigabyte: ["gigabyte"],
  Huawei: ["huawei"],
  Google: ["google"],
};

const BY_NAME = new Map<string, string>(
  Object.entries(BRANDS).flatMap(([brand, names]) => names.map((n): [string, string] => [n, brand])),
);

/** The brand a whole value names (`Dell Inc.` → `Dell`), or null. */
export function knownBrand(text: string): string | null {
  return BY_NAME.get(normalizeName(text)) ?? null;
}

/** Every way a brand is written, for finding brands inside longer text. */
export const BRAND_NAMES: readonly string[] = [...BY_NAME.keys()];
