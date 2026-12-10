# Drift for Dopame OS

Upstream: [MaxLeiter/Drift](https://github.com/MaxLeiter/Drift), v0.1.0 at commit `0c20460c1315f72c7dc20e0fd25f09355d4e677f`, MIT. See [LICENSE](LICENSE).

This desktop adaptation implements local accounts and multi-file snippets in a compact interface. It uses a Bun backend and an embedded SQLite database in the app's data directory. SQLite replaces PostgreSQL and the frontend calls the backend through same-origin requests. No separately installed services, OAuth credentials, or network connections are needed. Accounts use local usernames and passwords. The desktop adaptation covers the contest checklist. Existing upstream accounts and snippets, external hosting, GitHub Gist import, and CLI/API integrations are outside this port. Share links are opened within the same installation.

## Build and run

With acdev 1.2.3 and Bun, run `bun install --frozen-lockfile`, `acdev check --platform linux`, then `acdev build`. Install and open the resulting Drift app in Dopame OS. For development, use `acdev dev`. The app creates its database automatically on first launch.

## Acceptance steps

1. Register a username and password, sign out, then sign in with the same credentials.
2. Enter a snippet title, filename and contents. Select **Add file** and enter another file, then select **Create snippet**. Verify all files and their contents.
3. Create public, private and password-protected snippets. Open each saved link in Drift. A signed-out user can open public snippets, private snippets remain unavailable to other accounts, and password-protected snippets require the correct share password.
4. As the owner, bookmark a snippet, return to the list, and filter to **Bookmarks only**. Restart Drift and verify the bookmark persists.
5. Search by part of a title or owner. Edit a snippet and verify its files update. When editing a password-protected snippet, leave the password blank to keep the current password, or enter a new password to replace it.
6. Duplicate a snippet and verify the copy is private. Delete the copy through the inline confirmation and verify it leaves the list. A different account must not be able to edit or delete the original.
7. Paste public and password-protected links into **Share link** and select **Open link**. Verify both files render. Repeat after restarting Drift.

AI tools used: OpenAI Codex for implementation, documentation and verification.

## 新功能

- **Snippet bookmarks.** Sign in, open a snippet, and toggle **Bookmark snippet**. Return to the Drift home view and check **Bookmarks only**. The saved snippet remains listed after restarting Drift. Toggle the bookmark off and verify it disappears from the filtered list. Bookmarks belong to the signed-in account. Private snippets cannot be bookmarked by another account. Password-protected links still require the share password.
- **Search snippets.** Search titles and owners from the list. The filter is applied on the backend and preserves the account's visibility boundaries.
- **Duplicate and delete.** An owner can make a private copy or delete a snippet after an inline confirmation. Other accounts cannot perform these operations.

## 总管

- **UI operation.** The account and share forms have native controls with visible labels. File editors are numbered and grouped. The share password prompt, validation errors, and bookmark toggle expose their state through text or accessibility attributes. Use the acceptance steps above to exercise the UI.
- **Direct calls.** `sign_in` signs in to an existing account and returns the username, `create_snippet` creates a multi-file snippet at the requested visibility and returns a link, and `open_snippet` opens the link and returns the title and filenames. Register an account in the app, then call those three actions in order with acdev or the Dopame OS agent.

## Automated checks

Run `bun run check -- --platform linux`, `bun run build` and `bun run test`. The end-to-end suite checks account and multi-file flows, editing, searching, bookmark states across reload, private duplication, deletion, direct actions, visibility rules, password retention and ownership enforcement.
