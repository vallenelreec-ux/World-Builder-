# World Builder

A world builder and assets creator built with TypeScript, Vite, and Bun.

Originally scaffolded from `google-gemini/aistudio-repository-template`, this repository tracks both the application source and the project's technical specifications, import contract, UI audits, and iterative roadmaps.

## Repository Structure

```text
World-Builder-/
├── public/                              # Static assets served as-is
├── src/                                 # Application source code
├── tests/                               # Automated test suite
├── .env.example                         # Environment variable template
├── .gitignore
├── AGENTS.md                            # Guidelines for AI coding agents
├── PROJECT-OVERVIEW.md                  # Full project overview and goals
├── SHATTERED-WORLD-IMPORT-CONTRACT.md   # Import/integration contract for Shattered World
├── V8-IMPLEMENTATION-ROADMAP.md         # V8 roadmap
├── V8.1-IMPLEMENTATION-ROADMAP.md       # V8.1 roadmap
├── V8.2-IMPLEMENTATION-ROADMAP.md       # V8.2 roadmap
├── V9-EDITOR-UI-REDESIGN.md             # V9 editor UI redesign specification
├── V9-UI-AUDIT.md                       # V9 UI audit notes
├── bun.lock                             # Bun lockfile
├── conversation.md                      # Archived development conversation log
├── index.html                           # Vite HTML entry point
├── metadata.json                        # AI Studio application metadata
├── package.json                         # Dependencies and scripts
├── tsconfig.json                        # TypeScript configuration
└── vite.config.ts                       # Vite build configuration
```

## Documentation Index

| Document | Purpose |
| --- | --- |
| [`PROJECT-OVERVIEW.md`](./PROJECT-OVERVIEW.md) | Primary reference for project scope, features, and architecture |
| [`SHATTERED-WORLD-IMPORT-CONTRACT.md`](./SHATTERED-WORLD-IMPORT-CONTRACT.md) | Formal contract governing asset/world import compatibility |
| [`AGENTS.md`](./AGENTS.md) | Conventions and workflow rules for automated coding agents |
| [`V9-EDITOR-UI-REDESIGN.md`](./V9-EDITOR-UI-REDESIGN.md) | Current V9 editor UI redesign plan |
| [`V9-UI-AUDIT.md`](./V9-UI-AUDIT.md) | V9 interface review and audit findings |
| [`V8-IMPLEMENTATION-ROADMAP.md`](./V8-IMPLEMENTATION-ROADMAP.md) | Historical V8 implementation roadmap |
| [`V8.1-IMPLEMENTATION-ROADMAP.md`](./V8.1-IMPLEMENTATION-ROADMAP.md) | Historical V8.1 implementation roadmap |
| [`V8.2-IMPLEMENTATION-ROADMAP.md`](./V8.2-IMPLEMENTATION-ROADMAP.md) | Historical V8.2 implementation roadmap |
| [`conversation.md`](./conversation.md) | Archived design/development discussion |

## Tech Stack

- **Language:** TypeScript
- **Build Tool & Dev Server:** Vite
- **Package Manager / Lockfile:** Bun (`bun.lock`)
- **Entry Template:** `google-gemini/aistudio-repository-template`

See [`package.json`](./package.json) for the full list of runtime and development dependencies.

## Getting Started

### Prerequisites

- [Bun](https://bun.sh/) installed locally
- Git

### Installation

```bash
git clone [https://github.com/vallenelreec-ux/World-Builder-.git](https://github.com/vallenelreec-ux/World-Builder-.git)
cd World-Builder-
bun install
```

### Environment Variables

Copy the example environment file and configure the variables it declares before running the app:

```bash
cp .env.example .env
```

Keep `.env` out of version control (verify it is covered by `.gitignore`).

### Running Locally

Use the scripts defined in `package.json`:

```bash
bun run dev     # Start the Vite development server
bun run build   # Create a production build
bun run preview # Preview the production build locally
```

*(Confirm exact script names in `package.json` if any have been renamed or extended.)*

## Testing

Tests live inside the [`tests/`](./tests) directory. Run the test script configured in `package.json` (or `bun test` if using Bun's built-in test runner) after making changes, especially when touching logic related to [`SHATTERED-WORLD-IMPORT-CONTRACT.md`](./SHATTERED-WORLD-IMPORT-CONTRACT.md).

## Contributing & Agent Guidelines

- Read [`PROJECT-OVERVIEW.md`](./PROJECT-OVERVIEW.md) and [`AGENTS.md`](./AGENTS.md) before making architectural changes.
- Any modification affecting exported world or asset schemas should stay aligned with [`SHATTERED-WORLD-IMPORT-CONTRACT.md`](./SHATTERED-WORLD-IMPORT-CONTRACT.md).
- Check [`V9-EDITOR-UI-REDESIGN.md`](./V9-EDITOR-UI-REDESIGN.md) and [`V9-UI-AUDIT.md`](./V9-UI-AUDIT.md) before changing editor UI components.

## License

No `LICENSE` file is currently present in this repository root. By default, all rights are reserved by the repository owner unless a license is added later.
