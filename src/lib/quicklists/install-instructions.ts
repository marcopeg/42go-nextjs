export const getQuicklistInstallInstructions = (apiUrl: string) => `# QuickList agent setup

Use the QuickList personal API at ${apiUrl}. The paths below are suffixes to append to this URL. A request to the base URL has no suffix.

## Get and store the API key

1. If no QuickList credential is configured for this site, ask the user to open their QuickList profile, find QuickList API access, and create a token. If they still have a saved token, ask them to use it. If the profile shows an active token they no longer have, explain that rotating it invalidates the old key and ask whether they want to rotate it. The profile shows a new key only once.
2. Ask the user to enter the key through a secure secret input or a hidden terminal prompt. If the QuickList skill is installed, use its bundled \`python3 <skill-directory>/scripts/quicklist.py configure\` command with the setup code copied from the token dialog. The dialog also displays the raw key. For direct HTTP access, a copied setup code beginning with \`qlc1_\` contains Base64URL-encoded UTF-8 JSON with \`v: 1\`, \`baseUrl\` (the site origin), and \`token\` (the raw key). Decode it locally, verify the origin matches ${new URL(apiUrl).origin}, and use the token field as the key. Treat the entire code as a secret.
3. Keep the key in the agent's secret store, an OS keychain, or a local credential file outside the project readable only by the user. Keep it out of chat, logs, command arguments, and source control. Send it only to the configured QuickList origin as \`Authorization: Bearer <key>\`. Set \`Content-Type: application/json\` for JSON bodies.
4. Verify access with GET ${apiUrl}. Only lists enabled for API access by their owner appear, including accessible shared lists. For an existing list, the owner can enable access in the list's Info page under Agent API access.

## Lists and items

- GET the base URL to list accessible lists. Pass \`?limit=50&cursor=<nextCursor>\` for later pages until \`nextCursor\` is null. Resolve list names to IDs and ask the user when multiple lists match.
- POST the base URL to create an API-enabled list. Example body: \`{"title":"Shopping","mode":"todo","items":["Milk"]}\`. Mode can be \`todo\` or \`checklist\`. Initial items are optional.
- GET \`/{listId}\` for list details and items. PATCH the same path with \`{"title":"New name"}\`, \`{"mode":"checklist"}\`, or both. DELETE the same path to delete the list (owner only).
- GET \`/{listId}/items\` to read ordered items. POST with \`{"title":"Milk"}\` (optional integer \`position\`) or \`{"titles":["Milk","Eggs"]}\` (optional UUID \`afterId\`) to add items.
- PATCH \`/{listId}/items/{itemId}\` with \`{"title":"Oat milk"}\`, \`{"completed":true}\`, or both. DELETE the same path to remove the item.
- POST \`/{listId}/actions\` with \`{"action":"drop-completed"}\` to remove completed items from a to-do list or \`{"action":"reset-checklist"}\` to uncheck every item in a checklist.

## Sorting instructions and reordering

1. GET \`/{listId}/sorting-instructions\` to read the saved instructions. POST to the same path with \`{"sortingInstructions":"Group by aisle, with produce first."}\` to replace them. An empty string clears them. Save reusable rules rather than a snapshot of item IDs or positions.
2. When asked to sort, apply the user's current guidance and preserve compatible saved rules. Save the combined rules if the user provides new sorting guidance. If neither source provides instructions, ask the user what order they want before sorting. Before adding items or changing item text, make sure sorting instructions are available, then reorder the full list after the change. For a new list with initial items, obtain instructions before creating it and save them before reordering. Completion-only changes do not require a reorder.
3. GET \`/{listId}/reorder\` after any changes to instructions or items. Read \`list.sortingInstructions\` and every returned item (including completed items, whose completion state is omitted). Keep the exact \`ETag\` header, including quotes. Apply the saved rules and put unmatched items last in their current relative order unless the rules say otherwise.
4. POST \`/{listId}/reorder\` with \`If-Match\` set to that ETag and a JSON body shaped like \`{"items":[{"id":"<item UUID>","position":1}]}\`. Include every current item ID exactly once, with consecutive positions from 1 to the item count. On 409, fetch fresh context and recalculate. On 428, fetch a fresh ETag before resubmitting.
5. If the user already supplied the complete order as item IDs, the low-level endpoint is POST \`/{listId}/items/reorder\` with \`{"itemIds":["<item UUID>"]}\`, listing every item exactly once in order.
`;
