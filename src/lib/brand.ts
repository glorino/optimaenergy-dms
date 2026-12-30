// ============================================================================
// Optima Energy Resources — Brand configuration
// Colours sampled directly from the supplied logo (logo.jpeg)
//   Black surface  #000000   Orange mark  #FF9C08   White wordmark #FFFFFF
// ============================================================================

export const BRAND = {
  name: "Optima Energy Resources",
  shortName: "Optima Energy",
  tagline: "Document Management & e-Filing System",
  orange: "#FF9C08",
  black: "#000000",
  white: "#FFFFFF",
  // Production origin — swap here if the domain changes
  url: process.env.NEXT_PUBLIC_APP_URL ?? "https://optimaenergy.vercel.app",
  supportEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "support@optimaenergyresources.com",
} as const;

/** Roles — ordered from most to least privileged. */
export const ROLES = ["SUPER_ADMIN", "MANAGER", "DEPARTMENT_ADMIN", "STAFF"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: "Super Admin",
  MANAGER: "Manager",
  DEPARTMENT_ADMIN: "Department Admin",
  STAFF: "Staff",
};

export const ROLE_RANK: Record<Role, number> = {
  SUPER_ADMIN: 4,
  MANAGER: 3,
  DEPARTMENT_ADMIN: 2,
  STAFF: 1,
};

/**
 * Roles that bypass department scoping and can see every department.
 * Requirement: "THE MANAGER AND SUPER ADMIN CAN SEE ALL DEPARTMENT"
 */
export const GLOBAL_ROLES: Role[] = ["SUPER_ADMIN", "MANAGER"];

/** Roles allowed to create departments and provision user accounts. */
export const ADMIN_ROLES: Role[] = ["SUPER_ADMIN", "MANAGER"];

export function isGlobalRole(role: string): boolean {
  return GLOBAL_ROLES.includes(role as Role);
}

export function isAdminRole(role: string): boolean {
  return ADMIN_ROLES.includes(role as Role);
}

// ---------------------------------------------------------------------------
// Capabilities (fine-grained permissions layered on top of roles)
// ---------------------------------------------------------------------------

export const CAPABILITIES = [
  // Departments
  "department:create",
  "department:read:any",
  "department:read:own",
  "department:update",
  "department:delete",
  // Users
  "user:create",
  "user:read:any",
  "user:read:own",
  "user:update:any",
  "user:update:own",
  "user:delete",
  "user:reset_password",
  // Documents
  "document:read",
  "document:create",
  "document:update",
  "document:delete",
  "document:download",
  // Audit & system
  "audit:read",
  "settings:manage",
] as const;

export type Capability = (typeof CAPABILITIES)[number];

const STAFF_CAPS: Capability[] = [
  "department:read:own",
  "user:read:own",
  "user:update:own",
  "document:read",
  "document:create",
  "document:update",
  "document:download",
];

const DEPT_ADMIN_CAPS: Capability[] = [
  ...STAFF_CAPS,
  "department:read:own",
  "user:read:any",
  "user:create",
  "user:update:any",
  "user:reset_password",
  "document:delete",
];

const MANAGER_CAPS: Capability[] = [
  ...DEPT_ADMIN_CAPS,
  "department:create",
  "department:read:any",
  "department:update",
  "department:delete",
  "audit:read",
];

const SUPER_ADMIN_CAPS: Capability[] = [...MANAGER_CAPS, "settings:manage"];

export const ROLE_CAPABILITIES: Record<Role, Capability[]> = {
  STAFF: STAFF_CAPS,
  DEPARTMENT_ADMIN: DEPT_ADMIN_CAPS,
  MANAGER: MANAGER_CAPS,
  SUPER_ADMIN: SUPER_ADMIN_CAPS,
};

export function can(role: string, capability: Capability): boolean {
  const caps = ROLE_CAPABILITIES[role as Role];
  return !!caps && caps.includes(capability);
}

/** The Recycle Bin is visible to the roles that can delete records. */
export function canSeeRecycleBin(role: string): boolean {
  return can(role, "document:delete");
}

/** The permanent Archive is Super Admin territory only. */
export function canSeeArchive(role: string): boolean {
  return role === "SUPER_ADMIN";
}

// ---------------------------------------------------------------------------
// Document taxonomy — derived from the archive footage in the supplied video
// (binders marked "AGO", "PMS", "WAYBILL", "STOCK REPORT", "SUPPLIER LEASE"…)
// ---------------------------------------------------------------------------

export const PRODUCTS = [
  { value: "AGO", label: "AGO", full: "Automotive Gas Oil (Diesel)" },
  { value: "PMS", label: "PMS", full: "Premium Motor Spirit (Petrol)" },
  { value: "DPK", label: "DPK", full: "Dual Purpose Kerosene" },
  { value: "JET_A1", label: "JET A-1", full: "Aviation Turbine Fuel" },
  { value: "OTHER", label: "Other", full: "Non-fuel / General" },
] as const;

export type ProductValue = (typeof PRODUCTS)[number]["value"];

export const DOCUMENT_TYPES = [
  { value: "WAYBILL", label: "Waybill" },
  { value: "STOCK_REPORT", label: "Stock Report" },
  { value: "SUPPLIER_LEASE", label: "Supplier Lease" },
  { value: "INVOICE", label: "Invoice" },
  { value: "RECEIPT", label: "Receipt" },
  { value: "PURCHASE_ORDER", label: "Purchase Order (LPO)" },
  { value: "DELIVERY_NOTE", label: "Delivery Note" },
  { value: "AGREEMENT", label: "Agreement / Contract" },
  { value: "CORRESPONDENCE", label: "Correspondence" },
  { value: "REGULATORY", label: "Regulatory / Compliance" },
  { value: "FINANCIAL", label: "Financial" },
  { value: "HUMAN_RESOURCE", label: "Human Resource" },
  { value: "OTHER", label: "Other" },
] as const;

export type DocumentTypeValue = (typeof DOCUMENT_TYPES)[number]["value"];

export const DOCUMENT_STATUSES = [
  { value: "ACTIVE", label: "Active", tone: "success" },
  { value: "PENDING_REVIEW", label: "Pending Review", tone: "warning" },
  { value: "ARCHIVED", label: "Archived", tone: "neutral" },
  { value: "SUPERSEDED", label: "Superseded", tone: "muted" },
] as const;

export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number]["value"];

/**
 * Per-document access level (set at upload time).
 *   VIEW_ONLY      — recipients can open the record but cannot download it
 *   VIEW_DOWNLOAD  — recipients can open and download (default)
 */
export const ACCESS_LEVELS = [
  { value: "VIEW_ONLY", label: "View only", short: "View only", tone: "warning",
    hint: "Recipients can open the record in the browser but cannot download the file." },
  { value: "VIEW_DOWNLOAD", label: "View & download", short: "View + download", tone: "success",
    hint: "Recipients can open the record and download the original file." },
] as const;

export type AccessLevel = (typeof ACCESS_LEVELS)[number]["value"];

/** Days a deleted record stays in the Recycle Bin before moving to the Archive. */
export const RECYCLE_BIN_DAYS = 30;

/** Product presentation — AGO and PMS are two distinct products. */
export function productInfo(value: string): { value: string; label: string; full: string } {
  const p = PRODUCTS.find((x) => x.value === value);
  return p ? { value: p.value, label: p.label, full: p.full } : { value, label: value, full: value };
}

/** "AGO — Automotive Gas Oil (Diesel)" / "AGO (Automotive Gas Oil)" for compact UI. */
export function productLabel(value: string, compact = false): string {
  const p = productInfo(value);
  if (p.value === "OTHER") return p.label;
  return compact ? `${p.label} · ${p.full}` : `${p.label} — ${p.full}`;
}

/** Filing years offered in the year filter (current year back to 2015). */
export function filingYears(current = new Date().getFullYear()): number[] {
  const years: number[] = [];
  for (let y = current + 1; y >= 2015; y--) years.push(y);
  return years;
}
