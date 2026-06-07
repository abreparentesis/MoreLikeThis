
## Kanban discipline (DevPlanner)

This project's board is **`morelikethis`** in the shared DevPlanner workspace (`/Users/abrep/ClaudeCode/.devplanner-workspace`) — one server shows every project. Target this project's slug (`morelikethis`) when using the MCP tools. Cards are plain `.md` files; you have DevPlanner MCP tools (`list_cards`,
`get_card`, `create_card`, `update_card`, `move_card`, `add_task`, `toggle_task`).

Lane slugs are repurposed — the folder slug does NOT match its displayed column:
- `01-upcoming` = **Backlog** · `02-in-progress` = **Next** · `03-complete` = **In Progress** · `04-archive` = **Done** · `05-archive` = **Archive**

Keep the board honest as you work in this repo:
- Promote what you recommend doing soon into **Next** (`02-in-progress`).
- Before starting work on a card, `move_card` it to **In Progress** (`03-complete`).
- When you finish, `move_card` it to **Done** (`04-archive`) and `toggle_task` its items.
- When Done gets crowded with old cards, `move_card` the cold ones to **Archive** (`05-archive`) — collapsed by default and exempt from the reconciler/stale-flagger.
- New work with no card: `create_card` it (lands in Backlog) with a one-line `description`
  plus **Why / What / Success** in the body.

For scheduled/automated runs, bracket the work with the board helper (plain shell):
`python3 ~/.claude/skills/kanban/board.py start <card> --workspace /Users/abrep/ClaudeCode/.devplanner-workspace --project morelikethis` — moves the card to In Progress; a **Stop hook** auto-moves it to Done
when the session ends. Live subagent executions auto-appear as ephemeral 🤖 cards.

The board should reflect what is actually being worked on, not aspirations.
