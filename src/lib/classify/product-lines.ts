/**
 * Product lines and the type each is sold as (SPEC §9). A line with no type
 * (Inspiron) is sold as both laptops and desktops: it gives the brand only.
 * `code` lines are short codes (`Z2`, `RS1221+`), trusted only with their brand.
 */
export type ProductLine = { line: string; brand: string; type?: string; pattern?: RegExp; code?: true };

const L = (brand: string, type: string | undefined, ...lines: string[]): ProductLine[] =>
  lines.map((line) => (type ? { line, brand, type } : { line, brand }));

export const PRODUCT_LINES: ProductLine[] = [
  ...L("Dell", "Laptop", "Latitude", "XPS"),
  ...L("Dell", "Desktop", "OptiPlex"),
  ...L("Dell", "Workstation", "Precision"),
  ...L("Dell", "Server", "PowerEdge"),
  ...L("Dell", undefined, "Inspiron", "Vostro"),
  ...L("HP", "Laptop", "EliteBook", "ProBook", "ZBook", "Spectre", "Envy"),
  ...L("HP", "Desktop", "EliteDesk", "ProDesk"),
  ...L("HP", "All-in-one", "EliteOne", "ProOne"),
  ...["Z2", "Z4", "Z6", "Z8"].map((line): ProductLine => ({ line, brand: "HP", type: "Workstation", code: true })),
  ...L("HPE", "Server", "ProLiant"),
  ...L("Lenovo", "Laptop", "ThinkPad", "IdeaPad", "Yoga", "Legion"),
  ...L("Lenovo", "Desktop", "ThinkCentre"),
  ...L("Lenovo", "Workstation", "ThinkStation"),
  ...L("Lenovo", "Server", "ThinkSystem"),
  ...L("Apple", "Laptop", "MacBook"),
  ...L("Apple", "All-in-one", "iMac"),
  ...L("Apple", "Mini PC", "Mac mini"),
  ...L("Apple", "Desktop", "Mac Studio"),
  ...L("Apple", "Workstation", "Mac Pro"),
  ...L("Apple", "Tablet", "iPad"),
  ...L("Microsoft", "Laptop", "Surface Laptop", "Surface Book"),
  ...L("Microsoft", "Tablet", "Surface Pro", "Surface Go"),
  ...L("Microsoft", "All-in-one", "Surface Studio"),
  ...L("ASUS", "Laptop", "ExpertBook", "ZenBook", "VivoBook", "ROG"),
  ...L("ASUS", "Desktop", "ExpertCenter"),
  ...L("Acer", "Laptop", "TravelMate", "Swift"),
  ...L("Acer", "Desktop", "Veriton"),
  ...L("Acer", undefined, "Aspire"),
  ...L("Intel", "Mini PC", "NUC"),
  ...L("Synology", "NAS", "DiskStation", "RackStation"),
  { line: "DiskStation", brand: "Synology", type: "NAS", pattern: /^DS\d/i, code: true },
  { line: "RackStation", brand: "Synology", type: "NAS", pattern: /^RS\d/i, code: true },
];
