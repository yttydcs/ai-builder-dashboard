# AI Builder Agent Workspace — Dashboard

Conversation-first multi-machine, multi-Harness native Agent workspace. Main manages accounts, project-scoped workspaces, enrolled machines and direct Harness conversations; there are no legacy automatic planning/build/test/delivery workflows (`archive/auto-build-20261127` preserves prior branches).

## Run

```sh
npm ci
AI_BUILDER_CONTROLLER_URL=http://127.0.0.1:24001 npm run dev
```

Open the URL printed by Vite (default `127.0.0.1:24002`). Browser requests target relative `/api/v1` behind Vite's same-origin proxy (`AI_BUILDER_CONTROLLER_URL` in dev/preview or nginx in OCI).

- **Authentication**: Local email + password sign-in (`HttpOnly` cookie sessions + in-memory CSRF token). First administrator initialization uses an existing owner proof token (`POST /api/v1/auth/bootstrap`); subsequent members join via single-use invitation links (`#invite=...`, immediately stripped from the URL fragment). Legacy Bearer origin/token connection stays under advanced recovery only; no passwords or tokens are written to `localStorage`, `sessionStorage` or URLs.
- **Conversation-first workspace**: Opens on **新对话** with quick-start prompt chips (inserting editable text only), compact contextual pickers for project, machine, working directory (shown when multiple options exist), Harness and optional model selection (only when negotiated), Harness-native token autocomplete (`$` Codex skills, `/` ACP/Pi commands — `#` reserved for future platform syntax), and a quiet integrated send/stop composer.
- **Projects & RBAC**: Create projects, bind owner/editor-authorized machine directories (`ProjectLocation`), inspect members and create/revoke single-use invitations (`owner` only; `viewer` stays read-only).
- **Machine navigation**: Open **设备** to inspect **机器概览** or select an enrolled machine and its contextual **Harness**, **工作目录**, and **会话** views directly from the left navigation without nested device tabs or splits. Project scope stays explicit inside the machine page, and shared machines require a permitted project and its bound directory before inspection or conversation startup. Settings and revocation remain separate from opening machine details.
- **Failed startup recovery**: Startup errors are grouped with their transcript diagnostics. Unsent first messages remain visibly marked as drafts; **重新开始** opens a new workspace with the original machine, Harness, directory, model and project context. Recovery never sends automatically, and the failed session remains available. Independent message/permission/close failures remain visible. Unsupported adapters report genuine public-protocol boundaries instead of scraping private files.
- **Conversation presentation**: Harness branding uses bundled local SVGs for Codex, Antigravity, Claude Code, OpenCode, Gemini CLI, GitHub Copilot, Qwen Code and Pi, with a neutral custom-profile fallback. Active conversations keep fixed Harness context and native-ID copy actions once in the header while reserving the composer footer for dynamic model/native configuration controls and send/stop actions. Composer selectors/actions and quick starts share 32px desktop heights and 44px touch targets. Human messages align right; assistant replies align left. Only appended live text fades in, with reduced-motion support. Native Pi/ACP/Codex tool updates merge into cards that retain input, output, real status and expandable raw events.
- **Read results**: Sidebar activity uses one slot: a spinner while busy, then a dot only for an unread completed result. Read acknowledgement requires the focused, visible conversation at its latest messages and loaded history covering the result cursor. Only nonsecret platform-session read cursors persist in origin/account-scoped localStorage; credentials, prompts and drafts do not persist there, and sessionStorage stays empty.
- **Primary navigation & workspace docking**: Workspace, Assets, Configuration, Information, Devices and Account use a compact outer rail with a contextual resource column; mobile uses a bottom rail and resource drawers. Workspace navigation provides a permanently visible search input across machines, projects, sessions, Harnesses and directories, temporarily expanding folded matches and restoring folds on clear. Sessions and workspace panes/tabs support validated drag-and-drop docking (center open/swap, edge splits, tab reordering and split detachment) with full keyboard/menu parity, destructive unsent new-draft close protection, and account-scoped independent browser session views (`?popout=session`) that never end native Agent sessions on view close. Workspace tabs, splits and drafts stay mounted when changing modules, and starting from a device opens a new workspace tab.
- **Personal resources**: Account-private file uploads, safe image previews, download, rename, delete and explicit text-artifact archiving use the Controller library. Skills, plain text and JSON configurations support editing, version checks and export. Unsaved editors survive module changes, while identity changes clear account data. The browser does not scan machine directories or store file/configuration bodies locally.
- **Native configuration sync**: Each MCP or Skill has its own automatic-sync policy for all owned devices, selected devices or selected device/Harness pairs. Enabling it also synchronizes later saved versions to supported user-scope native targets. Delivery status distinguishes pending, offline, unsupported, conflict and written content; writing a native file does not verify that an Agent loaded it or that an MCP connected. Native configuration directories can be shared across projects or Harnesses. Turning automatic sync off preserves existing device copies. Explicit preview/apply/backup/rollback remains available independently, guarded by cloud versions and native hashes.
- **Memory integrations**: The Information page creates or updates one library configuration per built-in memory Skill/MCP source. The same configurations use the normal sync controls. Templates reference `AIB_MEMORY_MCP_TOKEN`; the device owner supplies that environment variable when starting Node. Tokens are not embedded in configuration bodies or automatically distributed. Antigravity currently cannot synchronize the token-environment form of a memory MCP.
- **Native model controls**: Model selection is searchable by name/ID and supports account-persisted pins using the Node-confirmed Harness identity. Missing native models retain their pin preference without becoming selectable. Thought levels and modes come from model-specific native options. New conversations read cached catalogs; a device Harness page can explicitly refresh/cancel a native catalog read, retaining the last good result and read time. ACP refresh can create an empty native history entry while negotiating; ordinary new-page visits do not warm ACP. Unknown native configuration state requires explicit model review before restarting.

## Validate / package

```sh
npm run typecheck
npm run lint
npm run test:run
npm run build
```

Static output goes to `dist/`.
