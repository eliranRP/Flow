# "לא רלוונטי" is kept on the server

**Date:** 2026-12-04
**Status:** Accepted (owner, 2026-12-04: "save it on the server", picked for FLOW-1422)
**Amends:** [0279](0279-attention-leaves-when-handled.md)

Amends [0279](0279-attention-leaves-when-handled.md): a project's לא רלוונטי marks are stored on the server, not on the device.

## Context

0279 gave two attention kinds with no fix a quiet לא רלוונטי: a renovation's ARV (the "חסר ARV" and "ARV מבוסס על הערכה שלכם" cards) and a project with no budget (the no-budget card). It kept each mark on the device that made it, in `localStorage` (`flow.not-relevant.project:<id>`), with no server write and no MCP tool, and listed a server flag as a follow-up. A mark on the phone did not reach the laptop or another member, so the card came back there.

## Decision

- The marks are stored per project and kind on the server: `projects.not_relevant`, the marked kinds out of `arv` and `budget` (null when none). Every member of the company reads them (the projects' own read rule), and `get_project` answers them as `not_relevant` (`[]` when none).
- The members who may edit the project write them (owner or editor), through `set_project_not_relevant(project, kind, marked)`; a viewer is refused. A mark is not a dated booking, so the books' lock does not apply.
- The app reads the marks from the project read and writes through that RPC. A tap shows at once (0180) and the write runs behind it; a failure takes the tap back with "לא הצלחנו לשמור.". The "סומן כלא רלוונטי" toast and its ביטול, and the marked row with its own ביטול, are as in 0279.
- MCP: `set_project_not_relevant` (idempotency key, the write rate limit, undo kind `project_not_relevant`), and `get_project` lists the marks (0095).
- The device store goes: the app no longer reads or writes `flow.not-relevant.*`. Marks already on a device are dropped, not moved: they were days old, on at most a few devices, and a dropped mark only shows its card again, where one tap marks it on the server.

## Alternatives rejected

- **Move a device's old marks to the server once, on first load.** It would write on a page open, on every device that still holds a key, for as long as one does, and a viewer's device would try a write it may not make. Few marks exist, and one tap restores each.
- **A table of marks (one row per project and kind).** Two fixed kinds on one project fit a column next to the project's other settings (its group, its budget), keep the projects' read rule, and come back with a project an MCP undo restores.
- **Keep the device store.** The owner's pick was the server.

## Consequences

- Marking on one device hides the card on every device and for every member.
- 0279's "a mark is stored … on this device … No server write and no MCP tool" no longer applies; the rest of 0279 stands.
- A mark made before this change, on a device, is not seen any more; its card shows until it is marked again.
