# Masulino project instructions

The current map is `docs/karte.md`. Where a document and the code disagree, the code wins.

## What this repository is

Staff workplace for Masulino Spielwelt, plus the domain packages and the Node API. The UI is German. `app/` is the shell. Feature screens live under `components/`. Domain rules live in `packages/` and do not import React. `server/` is the API. `app/api` proxies every call to that server.

## Invariants

- Preserve the German copy and the existing interactions unless the user requests a change.
- Keep domain rules outside display components. Server-side rules are the source of truth for permissions and external actions.
- Campaign actions, reminders, payments, and check-ins that the screen still treats as demos stay demos. Do not silently enable email, push, payment, customer imports, or background jobs.
- Reuse `components/ui` and the tokens in `app/globals.css`. Before creating or revising a surface, read `lib/ui/actions.ts` and `components/ui/block.tsx`, then follow `.cursor/skills/funktionsblock/SKILL.md`. A function is one Block. Verbs, icons, tones, and the fuse come from the action catalog.
- Treat the current CSS as the visual baseline. Consolidate duplicate rules only after comparing screenshots at the relevant viewport sizes.
- Do not infer credentials from the hosting manifest, and do not publish externally without a user request.
- Preserve `pnpm-lock.yaml` during ordinary edits, and preserve third-party license files.

## Development

Start, accounts, ports, and commands are in `README.md`. Surfaces and where each rule lives are in `docs/karte.md`. Validate a changed flow, then run `pnpm exec tsc --noEmit`.
