# iPhone expense Shortcut

Install [Expledge - Log Expense](https://www.icloud.com/shortcuts/846b2c10201747c7864b82a1ae60cc74). You do not need to build the Shortcut yourself.

## Install and connect

1. Open the link and follow Apple's setup instructions.
2. **When prompted for a storage location, select On My iPhone.** Do not select iCloud Drive or an existing Expledge folder. The Shortcut creates its own Expledge folder there.
3. Finish adding the Shortcut. In Expledge, open **Settings & Rules → Back Tap Shortcut** and create and copy a pairing code.
4. Open Shortcuts, run **Expledge - Log Expense**, enter the code, and allow the requested permissions. Initial pairing requires internet.
5. Return to Expledge and check that the connection status says **Connected**.

A code expires after ten minutes. If it expires, create another. If you lose an active code, cancel it and create another. Each account can have one active Shortcut connection. Accounts with multiple connections from an older version keep them until disconnected; sync every device's pending expenses before disconnecting and pairing one again.

## Back Tap and Action Button

For Back Tap, open **iPhone Settings → Accessibility → Touch → Back Tap**, select Double Tap or Triple Tap, and choose **Expledge - Log Expense**. Triple Tap helps reduce accidental activations.

On supported iPhones, open **Settings → Action Button → Shortcut → Choose a Shortcut** and choose **Expledge - Log Expense**. You can assign the same Shortcut to both controls. Expledge cannot verify whether these iOS settings are enabled.

## Offline use

The Shortcut saves each expense locally before attempting the network request. If there is no internet, iOS may display its own connection error and stop the Shortcut before its custom notification. The expense stays in the outbox and is retried during a later expense logging attempt when internet is available. Transaction IDs prevent duplicate uploads. It does not synchronize in the background or immediately upon reconnection. Avoid running multiple instances simultaneously.

## Disconnect and re-pair

First synchronize all pending offline expenses. This is especially important before switching accounts: never upload the old account's pending expenses to another account.

1. In Expledge, choose **Disconnect Shortcut** and confirm. Previously synchronized account data stays intact.
2. Open **Files → On My iPhone → Expledge**. If you selected another valid storage location during installation, find the Expledge folder within that location instead.
3. Delete **expledge-pairing.json** and **expledge-categories.json**. Keep **expledge-outbox.txt** intact; never delete an outbox containing unsynchronized expenses.
4. Generate a new code in Expledge, then run the Shortcut and enter it.

A revoked connection cannot synchronize until re-paired. Reinstalling the Shortcut does not remove its files. Keep the pairing file private.

## Troubleshooting and updates

- If a pairing code is expired, create another in Expledge. If it was already redeemed, check the connection status.
- If the Shortcut reports a missing or inaccessible folder, install it using the link above and choose **On My iPhone** when prompted, rather than a folder from another device. Preserve the old outbox and sync pending entries before changing accounts or locations.
- Expledge website updates are delivered through the existing Home Screen installation. Reopen the app when online to check for updates; an update may take effect after existing app windows close. No account data or pending entries need to be cleared.
- Compatible website and backend updates do not require reinstalling the Shortcut. If the Shortcut's own actions change in a future release, install the newer version from the updated iCloud link.

The [manual developer reference](iphone-shortcuts-developer.md) documents the API and earlier manual construction approach; ordinary users should install the Shortcut instead.
