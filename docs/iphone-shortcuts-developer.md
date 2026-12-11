# Developer reference: manual Shortcut construction

For normal installation, use the [installation guide](iphone-shortcuts.md). This historical reference is for developers and may not describe the distributed Shortcut exactly.

# iPhone expense shortcuts

The **Log Expense** Shortcut asks for **Amount → Category → Optional note**, in that order. Use the numeric input for amount and a single-selection list for category. The list uses full category names and includes an option to create one. Use Expledge itself for credits, self-transfers, and split expenses.

### Pair and initialize the local files

1. In Files, create **On My iPhone → Expledge**. Keep the files below private.
If you already use a Shortcut, keep its existing folder and filenames to preserve queued entries; the names below are for new setups.

2. In Expledge, go to **Settings & Rules → Back Tap Shortcut → Create pairing code**. In a temporary setup Shortcut, use **Get Contents of URL** to POST JSON to `https://expledge.vercel.app/api/auth/shortcut` with Text fields `action` = `redeem` and `code` = the pairing code. Redeem it within ten minutes.
3. Convert the response to a dictionary and check that `ok` is true. Save the full dictionary as JSON text in **Expledge → expledge-pairing.json** and **Expledge → expledge-categories.json**. To save each file, use **Get Text from Input**, **Set Name**, and **Save File** with **Ask Where to Save** off. The pairing file holds the device token. The categories file is refreshed after each successful upload.
4. If **expledge-outbox.txt** does not exist in the same folder, create it by saving a **Text** action containing one space. If you already have an outbox for this Expledge account, keep it. The server still understands older queued entries.

### Build Log Expense

1. Create a Shortcut named **Log Expense**. Read **expledge-pairing.json** and **expledge-categories.json** with **Get File from Folder → Get Dictionary from Input**. Set **Token** to the pairing file’s `token`. From the categories file, get `categoryPicker` and `addCategoryOption`.
2. **Amount.** Add **Ask for Input** with input type **Number** and prompt **Amount (₹)**. Save it as **Amount**. Use **Round Number** to round a copy to hundredths for validation. If Amount is less than 0.01 or differs from the rounded value, show a notification and stop the Shortcut.
3. **Category.** Add **Choose from List** using `categoryPicker`, with prompt **Category** and **Select Multiple** off. If the selected item equals `addCategoryOption`, ask for Text with prompt **New category name**. Use the entered name as **Category** and set **Create Category** to the Number `1`. For an existing category, use the selected item as **Category** and set **Create Category** to the Number `0`. New names need 1–40 characters and at least one letter or number. If the new name is invalid, stop before saving the entry.
4. **Note.** Add **Ask for Input** with type **Text** and prompt **Note (optional)**. Set the default to a single space so you can tap **Done** without typing. Save the result as **Note**. Expledge trims the default space to an empty note. Limit notes to 600 characters.
5. Add **Current Date → Format Date** using custom format `yyyy-MM-dd'T'HH:mm:ss.SSSXXXXX` as **Logged At**. Create **Entry ID** from two independent **Random Number** actions, each between 100000000 and 999999999, joined with a literal hyphen in a **Text** action.
6. Build a **Dictionary** with these exact keys and value types:

   | Key | Type | Value |
   | --- | --- | --- |
   | `id` | Text | Entry ID |
   | `timestamp` | Text | Logged At |
   | `amount` | Number | Amount |
   | `category` | Text | Category |
   | `createCategory` | Number | Create Category |
   | `note` | Text | Note |

7. Use **Get Text from Input** on the Dictionary, then **Base64 Encode** with line breaks set to **None**. Create a **Text** action with literal `v2:` immediately followed by the encoded result. Use **Append to Text File** to append that line to **Expledge → expledge-outbox.txt**, with **Make New Line** on. Save the entry before any network request.
8. Read **expledge-outbox.txt** as **Queue**. POST JSON to `https://expledge.vercel.app/api/ledger` with Text fields `action` = `shortcutBatch`, `token` = **Token**, and `queue` = **Queue**.
9. If the response dictionary’s `ok` is true, replace the outbox with a single space and overwrite **expledge-categories.json** with the response dictionary as JSON text. Keep **expledge-pairing.json** for the token. If the upload fails, keep the outbox so the next run can retry. Avoid overlapping Shortcut runs.
10. Run **Log Expense** once in the Shortcuts editor. Allow access to the local Expledge folder and the Expledge site if iOS asks. Then assign the Shortcut to either trigger below.

To refresh the picker after adding categories in Expledge without logging an expense, POST `action` = `shortcutCategories` and `token` = **Token** to `/api/ledger`, then save the successful response to **expledge-categories.json**. Offline runs use the last saved picker. If you switch Expledge accounts, sync the old outbox before pairing with the new account.

[Apple’s list picker instructions](https://support.apple.com/guide/shortcuts/apd4dcacc115/ios) · [Apple’s JSON POST instructions](https://support.apple.com/guide/shortcuts/apd58d46713f/ios)

### Launch it with Back Tap

Open **Settings → Accessibility → Touch → Back Tap**. Select **Double Tap** or **Triple Tap**, then choose **Log Expense** under **Shortcuts**. Use the gesture while your iPhone is unlocked to bring up the expense prompts. [Apple’s Back Tap guide](https://support.apple.com/guide/shortcuts/apd897693606/ios)

### Launch it with the Action Button

1. On an iPhone with an Action Button, open **Settings → Action Button**.
2. Swipe to **Shortcut**, tap **Choose a Shortcut**, and select **Log Expense**.
3. While your iPhone is unlocked, press and hold the Action Button. The Shortcut opens the numeric amount prompt, then the category picker, then the optional note prompt. Confirm the expense in Expledge after the first run. You can assign the same Shortcut to both Back Tap and the Action Button.

[Apple’s Action Button Shortcut guide](https://support.apple.com/guide/shortcuts/run-shortcuts-with-the-action-button-apdfea15680b/ios)

If you host your own Expledge instance, use its URL in the Shortcut requests.
