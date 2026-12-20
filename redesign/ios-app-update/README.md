# Prime iPhone app: the update that needs Xcode

Most of the app upgrade already runs from the website and reaches the installed app with no App Store update:
the iOS-style tab bar, pull to refresh, the in-app "no internet" screen, the share button, and the push
notification sending on the server. These steps add the parts that live inside the app itself. They are
applied to `ios-app/` on a Mac with Xcode; this folder only holds the files and steps.

What the new build adds:

1. **Push notifications actually reach the phone.** The current build asks for permission, but its AppDelegate
   never hands the phone's token to the site, so no notification can be addressed to it.
2. **Haptics** (the light tap on the tab bar, on pull to refresh and when an order is placed). The site already
   calls it; it starts working as soon as the plugin is in the app.
3. **An offline page when the app opens with no internet**, instead of a blank screen. (When the connection
   drops while the app is open, the site's own screen already covers that.)

## Before you start (once)

- In the Apple Developer site: **Certificates, Identifiers & Profiles > Keys > +**, tick **Apple Push
  Notifications service (APNs)**, continue, download the `.p8` file (Apple lets you download it only once).
  Note the **Key ID** shown next to it and your **Team ID** (top right of the developer site).
- In the store admin: **Integrations > Website > Apple push (iPhone app)**: enter the Key ID, Team ID, paste
  the whole text of the `.p8` file, keep **Builds = production** (TestFlight and App Store builds both use
  production), save, then press **Test**. "Apple accepted the key" means it is right.

## Steps on the Mac

```sh
cd ios-app
npm install @capacitor/haptics@^7
```

1. **AppDelegate:** open `ios/App/App/AppDelegate.swift` and paste the two methods from
   `AppDelegate-push.swift` (this folder) inside `class AppDelegate { ... }`.
2. **Offline page:** copy `offline.html` (this folder) to `ios-app/www/offline.html`, and in
   `ios-app/capacitor.config.json` add `"errorPath": "offline.html"` inside `"server"`:

   ```json
   "server": {
     "url": "https://primekw.net",
     "errorPath": "offline.html",
     ...
   }
   ```
3. Sync and open:

   ```sh
   npx cap sync ios
   npx cap open ios
   ```
4. In Xcode: select the **App** target > **General**, raise **Version** (for example 1.1) and **Build**.
   Check **Signing & Capabilities** still lists **Push Notifications** (it is already in `App.entitlements`).
5. **Product > Archive**, then **Distribute App > App Store Connect > Upload**.
6. In App Store Connect: send the build to **TestFlight** first, try it on your phone, then submit it for review.

## How to check it works

1. Install the new build (TestFlight), open the app, place a test order (the test code from Integrations works).
2. Allow notifications when the app asks after the order.
3. In the admin, mark the order **Completed**. Within seconds the phone shows "Your order PP-xxxxx is complete";
   tapping it opens the order.
4. Account > Profile in the app shows **Order notifications: On for this phone**.

Sign in with Apple is left for a later update, as agreed.
