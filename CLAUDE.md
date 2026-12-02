# MIZAN — Frontend Design & Architecture Guidelines

## Core Rules
- **NEVER** modify Supabase logic, database queries, authentication flows, API routes, or state management unless explicitly asked.
- **ALWAYS** inspect existing layout files (`layout.tsx`, `page.tsx`, `globals.css`, `tailwind.config.*`) before writing code so there are zero duplicate headers, broken grids, or double borders.
- **Keep Brand Identity Verbatim**: Preserve the "M" rounded square logo mark, "MIZAN", "MONEY, IN BALANCE", and the hero copy ("One balance for your life and your household.").

## Aesthetic Direction (Show-Stopping Fintech)
- **Theme**: Deep obsidian dark-first aesthetic (`#07090E`) with subtle ambient radial lighting, paired with a crisp light mode.
- **Surfaces & Borders**: Multi-layered frosted glass (`backdrop-blur-xl`, `bg-white/[0.03]`), ultra-subtle 1px hairline borders (`border-white/10`), and soft depth shadows. NEVER use thick or double white borders around cards or inputs.
- **Palette**: Luminous emerald-mint for positive balances/income, warm champagne-gold accents for household/VIP highlights, and soft coral-rose for expenses.
- **Typography & Numbers**: Bold, confident display headings; strictly use `tabular-nums` for all financial figures and balances.
- **Motion & Polish**: Tactile micro-interactions (hover lifts, smooth pill toggles, subtle entry animations) that feel fast and native.