import { round2, splitEqually } from "./finance";
import type {
  AppNotification,
  AuditEntry,
  Budget,
  CurrencyCode,
  DirectoryUser,
  Expense,
  Group,
  PersonalTxn,
  Profile,
  Settlement,
} from "./types";

const NOW = new Date();

const daysAgo = (days: number, hour = 19): string => {
  const d = new Date(NOW);
  d.setDate(d.getDate() - days);
  d.setHours(hour, 24, 0, 0);
  return d.toISOString();
};

const monthsAgo = (months: number, day: number): string => {
  const d = new Date(NOW.getFullYear(), NOW.getMonth() - months, day, 12, 0, 0);
  return d.toISOString();
};

export const ME = "u_me";
export const OMAR = "u_omar";
export const LAYLA = "u_layla";
export const NOUR = "u_nour";
export const HANA = "u_hana";

export interface MizanData {
  profile: Profile;
  groups: Group[];
  expenses: Expense[];
  settlements: Settlement[];
  audit: AuditEntry[];
  personal: PersonalTxn[];
  budgets: Budget[];
  notifications: AppNotification[];
}

export const DIRECTORY: DirectoryUser[] = [
  { id: "u_ziad", name: "Ziad Farouk", username: "ziad", avatarTone: "violet", baseCurrency: "EGP", hint: "Cairo · joined 2025" },
  { id: "u_mariam", name: "Mariam Adel", username: "mariam", avatarTone: "rose", baseCurrency: "EGP", hint: "Alexandria · joined 2024" },
  { id: "u_tarek", name: "Tarek Nabil", username: "tarek", avatarTone: "amber", baseCurrency: "SAR", hint: "Riyadh · joined 2026" },
  { id: "u_salma", name: "Salma Refaat", username: "salma", avatarTone: "jade", baseCurrency: "AED", hint: "Dubai · joined 2025" },
  { id: OMAR, name: "Omar Khaled", username: "omar", avatarTone: "violet", baseCurrency: "EGP", hint: "Roommate · Cairo" },
  { id: LAYLA, name: "Layla Hassan", username: "layla", avatarTone: "rose", baseCurrency: "EGP", hint: "Roommate · Cairo" },
  { id: NOUR, name: "Nour El-Sayed", username: "nour", avatarTone: "amber", baseCurrency: "USD", hint: "Weekend crew" },
  { id: HANA, name: "Hana Mostafa", username: "hana", avatarTone: "brand", baseCurrency: "EGP", hint: "Traveling this semester" },
];

interface ExpenseSeed {
  id: string;
  groupId: string;
  title: string;
  description: string;
  category: Expense["category"];
  amount: number;
  paidBy: string;
  participants: string[];
  date: string;
  receiptName?: string | null;
  deductPersonal?: boolean;
  editedAt?: string | null;
}

export function createSeedData(): MizanData {
  const profile: Profile = {
    id: ME,
    name: "User",
    username: "ahmed",
    email: "user@mizan.app",
    avatarUrl: null,
    avatarTone: "jade",
    baseCurrency: "EGP",
    pin: null,
    pinEnabled: false,
    onboarded: false,
    plan: "free",
    planExpiresAt: null,
    createdAt: monthsAgo(8, 12),
  };

  const apartment: Group = {
    id: "g_apartment",
    name: "University Apartment",
    description: "Share of rent, utilities and the weekly shop.",
    emoji: "🏠",
    currency: "EGP",
    receiptPolicy: "mandatory",
    publicBalances: false,
    inviteCode: "MZN-4F7K",
    createdAt: monthsAgo(8, 12),
    createdBy: ME,
    members: [
      { userId: ME, name: "User", username: "ahmed", role: "admin", status: "active", avatarTone: "jade", joinedAt: monthsAgo(8, 12) },
      { userId: OMAR, name: "Omar Khaled", username: "omar", role: "member", status: "active", avatarTone: "violet", joinedAt: monthsAgo(8, 14) },
      { userId: LAYLA, name: "Layla Hassan", username: "layla", role: "member", status: "active", avatarTone: "rose", joinedAt: monthsAgo(7, 2) },
      { userId: HANA, name: "Hana Mostafa", username: "hana", role: "member", status: "paused", avatarTone: "brand", joinedAt: monthsAgo(6, 9) },
    ],
  };

  const trip: Group = {
    id: "g_trip",
    name: "Weekend Trip",
    description: "Two nights on the coast — house, fuel and food.",
    emoji: "🌊",
    currency: "USD",
    receiptPolicy: "optional",
    publicBalances: true,
    inviteCode: "MZN-9QX2",
    createdAt: monthsAgo(1, 18),
    createdBy: ME,
    members: [
      { userId: ME, name: "User", username: "ahmed", role: "admin", status: "active", avatarTone: "jade", joinedAt: monthsAgo(1, 18) },
      { userId: LAYLA, name: "Layla Hassan", username: "layla", role: "member", status: "active", avatarTone: "rose", joinedAt: monthsAgo(1, 18) },
      { userId: NOUR, name: "Nour El-Sayed", username: "nour", role: "member", status: "active", avatarTone: "amber", joinedAt: monthsAgo(1, 19) },
      { userId: OMAR, name: "Omar Khaled", username: "omar", role: "member", status: "active", avatarTone: "violet", joinedAt: monthsAgo(1, 20) },
    ],
  };

  // A space the demo user is *not* in yet — makes invite codes and
  // @username discovery real rather than decorative.
  const nasr: Group = {
    id: "g_nasr",
    name: "Nasr City Flat",
    description: "Three friends splitting a flat near the metro.",
    emoji: "🏙️",
    currency: "EGP",
    receiptPolicy: "optional",
    publicBalances: false,
    inviteCode: "MZN-7T2B",
    createdAt: monthsAgo(3, 6),
    createdBy: "u_ziad",
    members: [
      { userId: "u_ziad", name: "Ziad Farouk", username: "ziad", role: "admin", status: "active", avatarTone: "violet", joinedAt: monthsAgo(3, 6) },
      { userId: "u_mariam", name: "Mariam Adel", username: "mariam", role: "member", status: "active", avatarTone: "rose", joinedAt: monthsAgo(3, 7) },
      { userId: "u_tarek", name: "Tarek Nabil", username: "tarek", role: "member", status: "active", avatarTone: "amber", joinedAt: monthsAgo(2, 11) },
    ],
  };

  const seeds: ExpenseSeed[] = [
    {
      id: "e_rent_nov",
      groupId: apartment.id,
      title: "November rent",
      description: "Full apartment rent, split across the three of us currently home.",
      category: "rent",
      amount: 7200,
      paidBy: ME,
      participants: [ME, OMAR, LAYLA],
      date: daysAgo(5),
      receiptName: "rent-november-2026.pdf",
      deductPersonal: true,
    },
    {
      id: "e_electric",
      groupId: apartment.id,
      title: "Electricity bill",
      description: "October meter reading — AC still on most nights.",
      category: "utilities",
      amount: 487.35,
      paidBy: OMAR,
      participants: [ME, OMAR, LAYLA],
      date: daysAgo(9),
      receiptName: "electricity-oct.jpg",
    },
    {
      id: "e_groceries",
      groupId: apartment.id,
      title: "Weekly groceries",
      description: "Metro market run: staples, coffee, cleaning spray.",
      category: "groceries",
      amount: 742.85,
      paidBy: LAYLA,
      participants: [ME, OMAR, LAYLA],
      date: daysAgo(4),
      receiptName: "metro-market.jpg",
    },
    {
      id: "e_internet",
      groupId: apartment.id,
      title: "Home internet",
      description: "Fiber 200GB plan, November.",
      category: "utilities",
      amount: 260,
      paidBy: ME,
      participants: [ME, OMAR, LAYLA],
      date: daysAgo(12),
      receiptName: "fiber-invoice.pdf",
      deductPersonal: true,
    },
    {
      id: "e_cleaning",
      groupId: apartment.id,
      title: "Cleaning supplies",
      description: "Bleach, mop head, trash bags.",
      category: "shopping",
      amount: 128.4,
      paidBy: OMAR,
      participants: [ME, OMAR],
      date: daysAgo(7),
      receiptName: "cleaning-supplies.jpg",
    },
    {
      id: "e_gas",
      groupId: apartment.id,
      title: "Gas cylinder",
      description: "Replacement cylinder for the kitchen.",
      category: "utilities",
      amount: 95,
      paidBy: LAYLA,
      participants: [ME, OMAR, LAYLA],
      date: daysAgo(15),
      receiptName: "gas-receipt.jpg",
    },
    {
      id: "e_desk",
      groupId: apartment.id,
      title: "Study desk",
      description: "Shared desk for the living room — originally 1,050 before delivery.",
      category: "study",
      amount: 1150.25,
      paidBy: ME,
      participants: [ME, LAYLA],
      date: daysAgo(20),
      receiptName: "desk-order.pdf",
      editedAt: daysAgo(19),
    },
    {
      id: "e_streaming",
      groupId: apartment.id,
      title: "Streaming subscription",
      description: "Family plan for the apartment TV.",
      category: "subscriptions",
      amount: 180,
      paidBy: OMAR,
      participants: [ME, OMAR, LAYLA],
      date: daysAgo(25),
      receiptName: null,
    },
    {
      id: "e_beach",
      groupId: trip.id,
      title: "Beach house · 2 nights",
      description: "Two-bedroom place in Dahab, split four ways.",
      category: "travel",
      amount: 420,
      paidBy: ME,
      participants: [ME, LAYLA, NOUR, OMAR],
      date: daysAgo(13),
      receiptName: "beach-house-booking.pdf",
      deductPersonal: true,
    },
    {
      id: "e_fuel",
      groupId: trip.id,
      title: "Fuel",
      description: "Round trip from Cairo.",
      category: "transport",
      amount: 86.4,
      paidBy: NOUR,
      participants: [ME, LAYLA, NOUR, OMAR],
      date: daysAgo(12),
      receiptName: "fuel-receipt.jpg",
    },
    {
      id: "e_dinner",
      groupId: trip.id,
      title: "Seafood dinner",
      description: "Last night on the marina.",
      category: "food",
      amount: 132.75,
      paidBy: LAYLA,
      participants: [ME, LAYLA, NOUR, OMAR],
      date: daysAgo(11),
      receiptName: "marina-dinner.jpg",
    },
    {
      id: "e_trip_food",
      groupId: trip.id,
      title: "Trip groceries",
      description: "Breakfast supplies — Layla skipped this one.",
      category: "groceries",
      amount: 64.3,
      paidBy: OMAR,
      participants: [ME, NOUR, OMAR],
      date: daysAgo(13),
      receiptName: null,
    },
  ];

  const expenses: Expense[] = seeds.map((seed) => {
    const group = seed.groupId === apartment.id ? apartment : trip;
    const { shares, roundingDelta } = splitEqually(seed.amount, seed.participants, seed.paidBy);
    return {
      id: seed.id,
      groupId: seed.groupId,
      title: seed.title,
      description: seed.description,
      category: seed.category,
      amount: seed.amount,
      currency: group.currency,
      paidBy: seed.paidBy,
      participants: seed.participants,
      shares,
      roundingDelta,
      date: seed.date,
      createdAt: seed.date,
      receiptName: seed.receiptName ?? null,
      receiptUrl: seed.receiptName ? `seed/${seed.receiptName}` : null,
      createdBy: seed.paidBy,
      editedAt: seed.editedAt ?? null,
      editCount: seed.editedAt ? 1 : 0,
      deductPersonal: Boolean(seed.deductPersonal),
    };
  });

  const settlements: Settlement[] = [
    {
      id: "s_omar_rent",
      groupId: apartment.id,
      from: OMAR,
      to: ME,
      amount: 1200,
      currency: "EGP",
      status: "pending",
      note: "November rent, first half",
      createdAt: daysAgo(0, 21),
      confirmedAt: null,
    },
    {
      id: "s_layla_rent",
      groupId: apartment.id,
      from: LAYLA,
      to: ME,
      amount: 2400,
      currency: "EGP",
      status: "confirmed",
      note: "October rent share",
      createdAt: daysAgo(3),
      confirmedAt: daysAgo(3, 21),
    },
    {
      id: "s_nour_trip",
      groupId: trip.id,
      from: NOUR,
      to: ME,
      amount: 120,
      currency: "USD",
      status: "confirmed",
      note: "Beach house share",
      createdAt: daysAgo(9),
      confirmedAt: daysAgo(9, 22),
    },
    {
      id: "s_omar_layla",
      groupId: trip.id,
      from: OMAR,
      to: LAYLA,
      amount: 45,
      currency: "USD",
      status: "pending",
      note: "Seafood dinner + fuel balance",
      createdAt: daysAgo(1),
      confirmedAt: null,
    },
  ];

  const groupName = (id: string) => (id === apartment.id ? apartment.name : trip.name);
  const userName = (id: string) =>
    id === ME
      ? "User"
      : DIRECTORY.find((u) => u.id === id)?.name ?? "Member";

  const audit: AuditEntry[] = [];

  for (const expense of expenses) {
    audit.push({
      id: `a_created_${expense.id}`,
      groupId: expense.groupId,
      entity: "expense",
      entityId: expense.id,
      action: "expense.created",
      actorId: expense.createdBy,
      actorName: userName(expense.createdBy),
      at: expense.createdAt,
      summary: `${expense.title} logged in ${groupName(expense.groupId)}`,
      before: null,
      after: JSON.stringify({
        title: expense.title,
        amount: expense.amount,
        currency: expense.currency,
        participants: expense.participants.length,
      }),
    });
  }

  const desk = expenses.find((e) => e.id === "e_desk");
  if (desk) {
    audit.push({
      id: "a_edited_desk",
      groupId: apartment.id,
      entity: "expense",
      entityId: desk.id,
      action: "expense.edited",
      actorId: ME,
      actorName: "User",
      at: daysAgo(19),
      summary: "Study desk updated: total corrected after delivery fee",
      before: JSON.stringify({ title: "Study desk", amount: 1050, currency: "EGP" }),
      after: JSON.stringify({ title: desk.title, amount: desk.amount, currency: desk.currency }),
    });
  }

  for (const settlement of settlements) {
    audit.push({
      id: `a_settle_req_${settlement.id}`,
      groupId: settlement.groupId,
      entity: "settlement",
      entityId: settlement.id,
      action: "settlement.requested",
      actorId: settlement.from,
      actorName: userName(settlement.from),
      at: settlement.createdAt,
      summary: `${userName(settlement.from)} marked ${settlement.amount} ${settlement.currency} as paid`,
      before: null,
      after: JSON.stringify({ amount: settlement.amount, currency: settlement.currency }),
    });
    if (settlement.confirmedAt) {
      audit.push({
        id: `a_settle_conf_${settlement.id}`,
        groupId: settlement.groupId,
        entity: "settlement",
        entityId: settlement.id,
        action: "settlement.confirmed",
        actorId: settlement.to,
        actorName: userName(settlement.to),
        at: settlement.confirmedAt,
        summary: `${userName(settlement.to)} confirmed receipt of ${settlement.amount} ${settlement.currency}`,
        before: null,
        after: JSON.stringify({ amount: settlement.amount, currency: settlement.currency }),
      });
    }
  }

  audit.push(
    {
      id: "a_member_paused",
      groupId: apartment.id,
      entity: "member",
      entityId: HANA,
      action: "member.paused",
      actorId: ME,
      actorName: "User",
      at: daysAgo(18),
      summary: "Hana marked away — excluded from new household bills",
      before: JSON.stringify({ status: "active" }),
      after: JSON.stringify({ status: "paused" }),
    },
    {
      id: "a_policy",
      groupId: apartment.id,
      entity: "settings",
      entityId: apartment.id,
      action: "settings.updated",
      actorId: ME,
      actorName: "User",
      at: daysAgo(26),
      summary: "Receipt requirement set to mandatory",
      before: JSON.stringify({ receiptPolicy: "optional" }),
      after: JSON.stringify({ receiptPolicy: "mandatory" }),
    },
  );

  audit.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  const personal: PersonalTxn[] = [
    { id: "p_salary_0", type: "income", amount: 18500, currency: "EGP", baseAmount: 18500, category: "income", note: "Monthly salary", date: monthsAgo(0, 1), source: "manual" },
    { id: "p_salary_1", type: "income", amount: 18500, currency: "EGP", baseAmount: 18500, category: "income", note: "Monthly salary", date: monthsAgo(1, 1), source: "manual" },
    { id: "p_freelance", type: "income", amount: 90, currency: "USD", baseAmount: 90, category: "income", note: "Freelance UI audit", date: daysAgo(8), source: "manual" },
    { id: "p_tutoring", type: "income", amount: 900, currency: "EGP", baseAmount: 900, category: "income", note: "Tutoring session", date: daysAgo(21), source: "manual" },
    { id: "p_rent_sync", type: "expense", amount: 2400, currency: "EGP", baseAmount: 2400, category: "rent", note: "Your share · November rent", date: daysAgo(5), source: "group-sync", groupId: apartment.id, groupName: apartment.name, groupExpenseId: "e_rent_nov" },
    { id: "p_net_sync", type: "expense", amount: 86.7, currency: "EGP", baseAmount: 86.7, category: "utilities", note: "Your share · Home internet", date: daysAgo(12), source: "group-sync", groupId: apartment.id, groupName: apartment.name, groupExpenseId: "e_internet" },
    { id: "p_beach_sync", type: "expense", amount: 105.1, currency: "USD", baseAmount: 105.1, category: "travel", note: "Your share · Beach house", date: daysAgo(13), source: "group-sync", groupId: trip.id, groupName: trip.name, groupExpenseId: "e_beach" },
    { id: "p_reimburse", type: "income", amount: 120, currency: "USD", baseAmount: 120, category: "settlement", note: "Nour settled · Beach house share", date: daysAgo(9), source: "settlement", groupId: trip.id, groupName: trip.name },
    { id: "p_groceries", type: "expense", amount: 1240, currency: "EGP", baseAmount: 1240, category: "groceries", note: "Groceries for the week", date: daysAgo(2), source: "manual" },
    { id: "p_coffee_1", type: "expense", amount: 45, currency: "EGP", baseAmount: 45, category: "coffee", note: "Flat white", date: daysAgo(0, 10), source: "manual" },
    { id: "p_transport", type: "expense", amount: 120, currency: "EGP", baseAmount: 120, category: "transport", note: "Metro card top-up", date: daysAgo(1), source: "manual" },
    { id: "p_dinner", type: "expense", amount: 260, currency: "EGP", baseAmount: 260, category: "food", note: "Dinner with the study group", date: daysAgo(3), source: "manual" },
    { id: "p_sneakers", type: "expense", amount: 1899, currency: "EGP", baseAmount: 1899, category: "shopping", note: "Running shoes", date: daysAgo(6), source: "manual" },
    { id: "p_course", type: "expense", amount: 350, currency: "EGP", baseAmount: 350, category: "study", note: "Design systems course", date: daysAgo(7), source: "manual" },
    { id: "p_pharmacy", type: "expense", amount: 240, currency: "EGP", baseAmount: 240, category: "health", note: "Pharmacy", date: daysAgo(10), source: "manual" },
    { id: "p_spotify", type: "expense", amount: 110, currency: "EGP", baseAmount: 110, category: "subscriptions", note: "Spotify", date: daysAgo(11), source: "manual" },
    { id: "p_phone", type: "expense", amount: 150, currency: "EGP", baseAmount: 150, category: "utilities", note: "Phone bill", date: daysAgo(14), source: "manual" },
    { id: "p_gift", type: "expense", amount: 300, currency: "EGP", baseAmount: 300, category: "shopping", note: "Birthday gift", date: daysAgo(16), source: "manual" },
    { id: "p_groceries_2", type: "expense", amount: 420, currency: "EGP", baseAmount: 420, category: "groceries", note: "Corner store", date: daysAgo(17), source: "manual" },
    { id: "p_cinema", type: "expense", amount: 220, currency: "EGP", baseAmount: 220, category: "entertainment", note: "Cinema tickets", date: daysAgo(19), source: "manual" },
    { id: "p_coffee_2", type: "expense", amount: 38, currency: "EGP", baseAmount: 38, category: "coffee", note: "Coffee on campus", date: daysAgo(22), source: "manual" },
    { id: "p_taxi", type: "expense", amount: 85, currency: "EGP", baseAmount: 85, category: "transport", note: "Late taxi home", date: daysAgo(24), source: "manual" },
    { id: "p_prev_rent", type: "expense", amount: 2400, currency: "EGP", baseAmount: 2400, category: "rent", note: "October rent share", date: monthsAgo(1, 5), source: "manual" },
    { id: "p_prev_groceries", type: "expense", amount: 980, currency: "EGP", baseAmount: 980, category: "groceries", note: "October groceries", date: monthsAgo(1, 12), source: "manual" },
    { id: "p_prev_fun", type: "expense", amount: 640, currency: "EGP", baseAmount: 640, category: "entertainment", note: "Concerts and cinema", date: monthsAgo(1, 18), source: "manual" },
    { id: "p_prev_study", type: "expense", amount: 500, currency: "EGP", baseAmount: 500, category: "study", note: "Textbooks", date: monthsAgo(1, 20), source: "manual" },
    { id: "p_prev_transport", type: "expense", amount: 400, currency: "EGP", baseAmount: 400, category: "transport", note: "Monthly transport", date: monthsAgo(1, 6), source: "manual" },
    { id: "p_two_rent", type: "expense", amount: 2400, currency: "EGP", baseAmount: 2400, category: "rent", note: "September rent share", date: monthsAgo(2, 5), source: "manual" },
    { id: "p_two_groceries", type: "expense", amount: 1650, currency: "EGP", baseAmount: 1650, category: "groceries", note: "September groceries", date: monthsAgo(2, 14), source: "manual" },
    { id: "p_two_fun", type: "expense", amount: 480, currency: "EGP", baseAmount: 480, category: "entertainment", note: "Weekend out", date: monthsAgo(2, 21), source: "manual" },
  ];

  const budgets: Budget[] = [
    { category: "food", limit: 2500 },
    { category: "groceries", limit: 1800 },
    { category: "transport", limit: 800 },
    { category: "entertainment", limit: 700 },
    { category: "study", limit: 1200 },
    { category: "shopping", limit: 2000 },
    { category: "utilities", limit: 600 },
    { category: "coffee", limit: 400 },
  ];

  const notifications: AppNotification[] = [
    {
      id: "n_settle_omar",
      kind: "settlement.requested",
      title: "Omar marked a settlement as paid",
      body: "E£1,200 · November rent, first half. Confirm receipt to clear it.",
      at: daysAgo(0, 21),
      read: false,
      groupId: apartment.id,
      actorName: "Omar Khaled",
    },
    {
      id: "n_groceries",
      kind: "expense.created",
      title: "New bill in University Apartment",
      body: "Layla logged Weekly groceries · E£742.85",
      at: daysAgo(4),
      read: false,
      groupId: apartment.id,
      actorName: "Layla Hassan",
    },
    {
      id: "n_trip_settle",
      kind: "settlement.requested",
      title: "Omar marked a trip settlement as paid",
      body: "$45.00 · Seafood dinner + fuel balance, waiting on Layla.",
      at: daysAgo(1),
      read: true,
      groupId: trip.id,
      actorName: "Omar Khaled",
    },
    {
      id: "n_layla_confirmed",
      kind: "settlement.confirmed",
      title: "Layla confirmed your settlement",
      body: "E£2,400 cleared in University Apartment.",
      at: daysAgo(3, 21),
      read: true,
      groupId: apartment.id,
      actorName: "Layla Hassan",
    },
    {
      id: "n_desk_edit",
      kind: "expense.edited",
      title: "Study desk was edited",
      body: "Total corrected after the delivery fee. Previous version kept in the audit trail.",
      at: daysAgo(19),
      read: true,
      groupId: apartment.id,
      actorName: "User",
    },
    {
      id: "n_hana_paused",
      kind: "member.paused",
      title: "Hana is away",
      body: "She'll be excluded from new household bills until she's back.",
      at: daysAgo(18),
      read: true,
      groupId: apartment.id,
      actorName: "User",
    },
  ];

  return {
    profile,
    groups: [apartment, trip, nasr],
    expenses,
    settlements,
    audit,
    personal,
    budgets,
    notifications,
  };
}

/** Seeded mid-market rates used by the SDG demo conversion. */
const SDG_PER_USD = 600;
const RWF_PER_USD = 1475;
/** 1 EGP ≈ 48.6 per USD, 1 SDG ≈ 600 per USD → 1 EGP ≈ 12.5 SDG. */
const EGP_TO_SDG = SDG_PER_USD / 48.6;
const sdg = (egpAmount: number): number => round2(Math.round(egpAmount * EGP_TO_SDG * 100) / 100);
const rwfToSdg = (amount: number): number => round2((amount / RWF_PER_USD) * SDG_PER_USD);
const usdToSdg = (amount: number): number => round2(amount * SDG_PER_USD);
const sdgLabel = (amount: number): string =>
  `SDG ${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

const scaledJson = (raw: string | null, factor: number, currency: "EGP" | "SDG"): string | null => {
  if (!raw) return raw;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed.amount === "number") parsed.amount = Math.round(parsed.amount * factor * 100) / 100;
    if (parsed.currency === "EGP" || parsed.currency === "SDG") parsed.currency = currency;
    return JSON.stringify(parsed);
  } catch {
    return raw;
  }
};

/**
 * Client-side live demo workspace: one shared apartment in SDG, a personal
 * wallet with SDG, RWF and USD activity, and pending + confirmed settlements.
 * It lives only in browser state / localStorage and never touches Supabase.
 */
export function createDemoData(): MizanData {
  const base = createSeedData();
  const apartment = base.groups.find((group) => group.id === "g_apartment") ?? base.groups[0];

  const profile: Profile = {
    ...base.profile,
    id: ME,
    name: "Demo User",
    username: "demo",
    email: "demo@mizan.app",
    baseCurrency: "SDG",
    plan: "free",
    planExpiresAt: null,
    pin: null,
    pinEnabled: false,
    onboarded: true,
  };

  const groups: Group[] = [
    {
      ...apartment,
      currency: "SDG",
      createdBy: ME,
      members: apartment.members.map((member) =>
        member.userId === ME
          ? { ...member, name: profile.name, username: profile.username }
          : member,
      ),
    },
  ];

  const expenses: Expense[] = base.expenses
    .filter((expense) => expense.groupId === apartment.id)
    .map((expense) => {
      const amount = sdg(expense.amount);
      const { shares, roundingDelta } = splitEqually(amount, expense.participants, expense.paidBy);
      return { ...expense, amount, currency: "SDG" as CurrencyCode, shares, roundingDelta };
    });
  const settlements: Settlement[] = base.settlements
    .filter((settlement) => settlement.groupId === apartment.id)
    .map((settlement) => ({
      ...settlement,
      amount: sdg(settlement.amount),
      currency: "SDG" as CurrencyCode,
    }));

  const userName = (id: string): string =>
    id === ME ? profile.name : DIRECTORY.find((u) => u.id === id)?.name ?? "Member";

  // Rebuild apartment audit rows so every stored amount and currency is SDG.
  const audit: AuditEntry[] = base.audit
    .filter((entry) => entry.groupId === apartment.id)
    .filter((entry) => !(entry.entity === "settlement"))
    .map((entry) => {
      const next =
        entry.entity === "expense"
          ? {
              ...entry,
              before: scaledJson(entry.before, EGP_TO_SDG, "SDG"),
              after: scaledJson(entry.after, EGP_TO_SDG, "SDG"),
            }
          : entry;
      return next.actorName === "User" ? { ...next, actorName: profile.name } : next;
    });

  for (const settlement of settlements) {
    audit.push({
      id: `a_settle_req_${settlement.id}`,
      groupId: settlement.groupId,
      entity: "settlement",
      entityId: settlement.id,
      action: "settlement.requested",
      actorId: settlement.from,
      actorName: userName(settlement.from),
      at: settlement.createdAt,
      summary: `${userName(settlement.from)} marked ${settlement.amount} SDG as paid`,
      before: null,
      after: JSON.stringify({ amount: settlement.amount, currency: "SDG" }),
    });
    if (settlement.confirmedAt) {
      audit.push({
        id: `a_settle_conf_${settlement.id}`,
        groupId: settlement.groupId,
        entity: "settlement",
        entityId: settlement.id,
        action: "settlement.confirmed",
        actorId: settlement.to,
        actorName: userName(settlement.to),
        at: settlement.confirmedAt,
        summary: `${userName(settlement.to)} confirmed receipt of ${settlement.amount} SDG`,
        before: null,
        after: JSON.stringify({ amount: settlement.amount, currency: "SDG" }),
      });
    }
  }
  audit.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  const notificationBodies: Record<string, string> = {
    n_settle_omar: `${sdgLabel(sdg(1200))} · November rent, first half. Confirm receipt to clear it.`,
    n_groceries: `Layla logged Weekly groceries · ${sdgLabel(sdg(742.85))}`,
    n_layla_confirmed: `${sdgLabel(sdg(2400))} cleared in University Apartment.`,
  };
  const notifications = base.notifications
    .filter((notification) => notification.groupId === apartment.id)
    .map((notification) => ({
      ...notification,
      body: notificationBodies[notification.id] ?? notification.body,
    }));

  const rwfPersonal: PersonalTxn[] = [
    {
      id: "p_demo_rwf_income",
      type: "income",
      amount: 450000,
      currency: "RWF",
      baseAmount: rwfToSdg(450000),
      category: "income",
      note: "Kigali freelance project",
      date: daysAgo(2, 10),
      source: "manual",
    },
    {
      id: "p_demo_rwf_rent",
      type: "expense",
      amount: 120000,
      currency: "RWF",
      baseAmount: rwfToSdg(120000),
      category: "rent",
      note: "Kigali room deposit",
      date: daysAgo(6),
      source: "manual",
    },
    {
      id: "p_demo_rwf_market",
      type: "expense",
      amount: 18500,
      currency: "RWF",
      baseAmount: rwfToSdg(18500),
      category: "groceries",
      note: "Kimironko market",
      date: daysAgo(3),
      source: "manual",
    },
    {
      id: "p_demo_rwf_moto",
      type: "expense",
      amount: 3500,
      currency: "RWF",
      baseAmount: rwfToSdg(3500),
      category: "transport",
      note: "Moto taxi",
      date: daysAgo(1, 9),
      source: "manual",
    },
  ];

  // Primary wallet entries move from EGP to SDG; USD entries stay in USD.
  const primaryPersonal: PersonalTxn[] = base.personal.map((txn) => {
    if (txn.currency === "EGP") {
      const amount = sdg(txn.amount);
      return { ...txn, amount, currency: "SDG" as CurrencyCode, baseAmount: amount };
    }
    if (txn.currency === "USD") {
      return { ...txn, baseAmount: usdToSdg(txn.amount) };
    }
    return txn;
  });

  const personal = [...rwfPersonal, ...primaryPersonal].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  );

  const budgets: Budget[] = base.budgets.map((budget) => ({
    ...budget,
    limit: Math.max(1, Math.round(budget.limit * EGP_TO_SDG)),
  }));

  return {
    profile,
    groups,
    expenses,
    settlements,
    audit,
    personal,
    budgets,
    notifications,
  };
}

export type { CurrencyCode };
