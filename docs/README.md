# North Star project documents

Read these before building or changing any feature. They describe the live system as of 29 Oct 2026; **Approved (Qn)** marks owner decisions from the STAGE 3 QUESTIONS sheet, **Unresolved** marks what is not yet known, **Proposal** marks suggestions not yet agreed.

| # | Document | Answers |
|---|---|---|
| 1 | [ARCHITECTURE.md](ARCHITECTURE.md) — Technical Requirements (TRD) | Stack, tools, APIs, integrations, server functions, scheduled jobs, environments |
| 2 | [APP_FLOW.md](APP_FLOW.md) — App flow | Client lifecycle, sign-in routing, navigation per role, what every button does and which page comes next |
| 3 | [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) — UI/UX design brief | Look and feel, colours, typography, components, states, screen layouts |
| 4 | [DATABASE.md](DATABASE.md) — Backend schema | Auth flow, every table with columns and relationships, access rules, helper functions, migrations |
| 5 | [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) — Implementation plan | How it was built, what comes next in order, and the sequence for any new feature |
| 6 | [PRD.md](PRD.md) — Product requirements | Scope, user journeys, every feature with acceptance criteria, success measures, open decisions |
| 7 | [SECURITY.md](SECURITY.md) | Roles and permissions, data isolation, secrets (names only), email switch, audit outcome |
| 8 | [CODE_STYLE.md](CODE_STYLE.md) | Conventions, structure, verified commands |
| 9 | [TESTING.md](TESTING.md) | Unit tests, SQL suites, acceptance tests, release checklist, untested areas |

When a decision changes, update every document it touches in the same change.
