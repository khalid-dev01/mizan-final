export type Locale = "en" | "ar";
export type ThemeMode = "dark" | "light" | "system";
export type Dir = "ltr" | "rtl";
export type PlanTier = "free" | "plus";
export type SplitMode = "equal" | "shares" | "exact";

export type CurrencyCode = "EGP" | "USD" | "EUR" | "GBP" | "SAR" | "AED" | "RWF" | "SDG";

export interface CurrencyMeta {
  code: CurrencyCode;
  symbol: string;
  en: string;
  ar: string;
  /** units per 1 USD — seeds the converter before live rates land */
  seedRate: number;
  live: boolean;
  /** number of fraction digits used when formatting amounts */
  decimals: number;
}

/**
 * Display order across the whole app: the two new currencies (RWF, SDG) come
 * first, then the earlier set. Every picker maps this array, so the order here
 * is the order in space creation, expense creation, the switcher and settings.
 */
export const CURRENCIES: CurrencyMeta[] = [
  { code: "RWF", symbol: "FRw", en: "Rwandan Franc", ar: "فرنك رواندي", seedRate: 1475, live: false, decimals: 0 },
  { code: "SDG", symbol: "SDG", en: "Sudanese Pound", ar: "جنيه سوداني", seedRate: 600, live: false, decimals: 2 },
  { code: "EGP", symbol: "E£", en: "Egyptian Pound", ar: "جنيه مصري", seedRate: 48.6, live: false, decimals: 2 },
  { code: "USD", symbol: "$", en: "US Dollar", ar: "دولار أمريكي", seedRate: 1, live: true, decimals: 2 },
  { code: "EUR", symbol: "€", en: "Euro", ar: "يورو", seedRate: 0.92, live: true, decimals: 2 },
  { code: "GBP", symbol: "£", en: "British Pound", ar: "جنيه إسترليني", seedRate: 0.79, live: true, decimals: 2 },
  { code: "SAR", symbol: "SAR", en: "Saudi Riyal", ar: "ريال سعودي", seedRate: 3.75, live: false, decimals: 2 },
  { code: "AED", symbol: "AED", en: "UAE Dirham", ar: "درهم إماراتي", seedRate: 3.6725, live: false, decimals: 2 },
];

export const currencyMeta = (code: CurrencyCode): CurrencyMeta =>
  CURRENCIES.find((c) => c.code === code) ?? CURRENCIES[0];

export type CategoryId =
  | "food"
  | "groceries"
  | "transport"
  | "rent"
  | "utilities"
  | "study"
  | "entertainment"
  | "health"
  | "shopping"
  | "coffee"
  | "travel"
  | "subscriptions"
  | "income"
  | "settlement"
  | "other";

export interface CategoryMeta {
  id: CategoryId;
  en: string;
  ar: string;
  icon: string;
  /** tailwind-safe rgb token name for charts */
  tone: "brand" | "jade" | "rose" | "amber" | "violet" | "muted";
}

export const CATEGORIES: CategoryMeta[] = [
  { id: "food", en: "Food & dining", ar: "طعام ومطاعم", icon: "utensils", tone: "amber" },
  { id: "groceries", en: "Groceries", ar: "بقالة", icon: "shopping-basket", tone: "jade" },
  { id: "transport", en: "Transport", ar: "مواصلات", icon: "bus", tone: "violet" },
  { id: "rent", en: "Rent", ar: "إيجار", icon: "house", tone: "brand" },
  { id: "utilities", en: "Utilities", ar: "فواتير", icon: "plug", tone: "brand" },
  { id: "study", en: "Study", ar: "دراسة", icon: "graduation-cap", tone: "violet" },
  { id: "entertainment", en: "Entertainment", ar: "ترفيه", icon: "clapperboard", tone: "rose" },
  { id: "health", en: "Health", ar: "صحة", icon: "heart-pulse", tone: "rose" },
  { id: "shopping", en: "Shopping", ar: "تسوق", icon: "shopping-bag", tone: "amber" },
  { id: "coffee", en: "Coffee", ar: "قهوة", icon: "coffee", tone: "amber" },
  { id: "travel", en: "Travel", ar: "سفر", icon: "plane", tone: "violet" },
  { id: "subscriptions", en: "Subscriptions", ar: "اشتراكات", icon: "repeat", tone: "muted" },
  { id: "income", en: "Income", ar: "دخل", icon: "banknote", tone: "jade" },
  { id: "settlement", en: "Settlement", ar: "تسوية", icon: "handshake", tone: "brand" },
  { id: "other", en: "Other", ar: "أخرى", icon: "circle-ellipsis", tone: "muted" },
];

export const categoryMeta = (id: CategoryId): CategoryMeta =>
  CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1];

export interface Profile {
  id: string;
  name: string;
  username: string;
  email: string;
  avatarUrl: string | null;
  avatarTone: string;
  baseCurrency: CurrencyCode;
  pin: string | null;
  pinEnabled: boolean;
  onboarded: boolean;
  createdAt: string;
  /** Subscription tier exposed by my_profile(). Defaults to free. */
  plan?: PlanTier;
  /** ISO timestamp; null on free or on a Plus plan with no end date. */
  planExpiresAt?: string | null;
}

export type MemberRole = "admin" | "member";
export type MemberStatus = "active" | "paused";
export type ReceiptPolicy = "mandatory" | "optional";

export interface GroupMember {
  userId: string;
  name: string;
  username: string;
  role: MemberRole;
  status: MemberStatus;
  avatarUrl?: string | null;
  avatarTone: string;
  joinedAt: string;
}

export interface Group {
  id: string;
  name: string;
  description: string;
  emoji: string;
  currency: CurrencyCode;
  receiptPolicy: ReceiptPolicy;
  /** Admin setting: show the full group ledger to every member. Default off. */
  publicBalances: boolean;
  inviteCode: string;
  members: GroupMember[];
  createdAt: string;
  /** Creator id when known (demo seed / legacy rows). */
  createdBy?: string;
}

export interface ExpenseShare {
  userId: string;
  amount: number;
  /** Share weight for By-Shares splits (default 1 for equal/exact shares). */
  shareCount?: number;
}

export interface Expense {
  id: string;
  groupId: string;
  title: string;
  description: string;
  category: CategoryId;
  amount: number;
  currency: CurrencyCode;
  paidBy: string;
  participants: string[];
  shares: ExpenseShare[];
  /** total collected from ceiling rounding above the receipt total */
  roundingDelta: number;
  date: string;
  createdAt: string;
  receiptName: string | null;
  receiptUrl: string | null;
  /** Object path in the private `receipts` bucket (cloud mode). */
  receiptPath?: string | null;
  createdBy: string;
  editedAt: string | null;
  editCount: number;
  /** mirrored into the payer's private wallet */
  deductPersonal: boolean;
  /** visible only to the creator, payer, split participants and space admins */
  isPrivate?: boolean;
  /** Split mode: equal (default), shares or exact amounts. */
  shareMode?: SplitMode;
  /** Optional guest / share label. Lives on the protected expense row. */
  shareNote?: string | null;
  /** Per-participant weights (shares) or amounts (exact), keyed by user id. */
  shareInput?: Record<string, number> | null;
}

export type SettlementStatus = "pending" | "confirmed" | "declined";

export interface Settlement {
  id: string;
  groupId: string;
  from: string;
  to: string;
  amount: number;
  currency: CurrencyCode;
  status: SettlementStatus;
  note: string;
  createdAt: string;
  confirmedAt: string | null;
  /** visible only to the two parties and space admins */
  isPrivate?: boolean;
}

export type AuditEntity = "expense" | "settlement" | "member" | "settings";
export type AuditAction =
  | "expense.created"
  | "expense.edited"
  | "settlement.requested"
  | "settlement.confirmed"
  | "settlement.declined"
  | "settlement.cancelled"
  | "member.paused"
  | "member.resumed"
  | "member.added"
  | "member.removed"
  | "settings.updated";

export interface AuditEntry {
  id: string;
  groupId: string;
  entity: AuditEntity;
  entityId: string;
  action: AuditAction;
  actorId: string;
  actorName: string;
  at: string;
  summary: string;
  before: string | null;
  after: string | null;
}

export type PersonalSource = "manual" | "group-sync" | "settlement";

export interface PersonalTxn {
  id: string;
  type: "income" | "expense";
  amount: number;
  currency: CurrencyCode;
  /** amount converted into the profile base currency at log time */
  baseAmount: number;
  category: CategoryId;
  note: string;
  date: string;
  source: PersonalSource;
  groupId?: string;
  groupName?: string;
  /** links a mirrored wallet entry back to its shared bill */
  groupExpenseId?: string;
}

export interface Budget {
  category: CategoryId;
  limit: number;
}

export type NotificationKind =
  | "expense.created"
  | "expense.edited"
  | "settlement.requested"
  | "settlement.confirmed"
  | "member.paused"
  | "member.added"
  | "system";

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  at: string;
  read: boolean;
  groupId?: string;
  actorName?: string;
}

export interface FxState {
  /** units per 1 USD */
  rates: Record<string, number>;
  updatedAt: string;
  source: "seeded" | "live";
  loading: boolean;
}

export interface Preferences {
  locale: Locale;
  theme: ThemeMode;
  notifications: boolean;
}

export interface DirectoryUser {
  id: string;
  name: string;
  username: string;
  avatarTone: string;
  baseCurrency: CurrencyCode;
  hint: string;
}
