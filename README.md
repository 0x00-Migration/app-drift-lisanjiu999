# Drift for Dopame OS

Upstream: [MaxLeiter/Drift](https://github.com/MaxLeiter/Drift), v0.1.0 at commit `0c20460c1315f72c7dc20e0fd25f09355d4e677f`, MIT. See [LICENSE](LICENSE).

This desktop adaptation implements Drift's account and multi-file snippet workflows in a compact interface. It uses a Bun backend and an embedded SQLite database in the app's data directory. SQLite replaces PostgreSQL and the frontend calls the backend through same-origin requests. No separately installed services, OAuth credentials, or network connections are needed. Accounts use local usernames and passwords. The desktop adaptation covers the contest checklist. Existing upstream accounts and snippets, external hosting, GitHub Gist import, and CLI/API integrations are outside this port. Share links are opened within the same installation.

## Build and run

With acdev 1.2.3 and Bun, run `bun install --frozen-lockfile`, `acdev check --platform linux`, then `acdev build`. Install and open the resulting Drift app in Dopame OS. For development, use `acdev dev`. The app creates its database automatically on first launch.

## Acceptance steps

1. Register a username and password, sign out, then sign in with the same credentials.
2. Enter a snippet title and the first filename and contents. Select **Add file**, enter the second filename and contents, then select **Create snippet**. Verify both files appear with their original contents.
3. Create one snippet per visibility option. Save each link from **Snippet share link**. Sign out and verify that the public link opens, the private link is unavailable, and the password-protected link requires the correct password before showing either file. Sign back in and verify the private link opens for the owner.
4. Paste each link into **Share link** and select **Open link**. Close and reopen Drift, then check that the snippets and account are still available. Repeat with a second account and distinct snippets.

AI tools used: OpenAI Codex for implementation, documentation and verification.

## 新功能

- **Snippet bookmarks.** Sign in, open a snippet, and toggle **Bookmark snippet**. Return to the Drift home view and check **Bookmarks only**. The saved snippet remains listed after restarting Drift. Toggle the bookmark off and verify it disappears from the filtered list. Bookmarks belong to the signed-in account. Password-protected links still require the share password.

## 总管

- **UI operation.** The account and share forms have native controls with visible labels. File editors are numbered and grouped. The share password prompt, validation errors, and bookmark toggle expose their state through text or accessibility attributes. Use the acceptance steps above to exercise the UI.
- **Direct calls.** `sign_in` signs in to an existing account, `create_snippet` creates a multi-file snippet at the requested visibility and returns a link, and `open_snippet` opens the link and returns the title and filenames. Register an account in the app, then call those three actions in order with acdev or the Dopame OS agent.
