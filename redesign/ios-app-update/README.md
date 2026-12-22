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

4. **Sign in with Apple inside the app** (the phone's own Face ID sheet). The button appears on the account page
   only in builds that have the plugin, so older installs are unaffected.

## Before you start (once)

In the Apple Developer site, **Certificates, Identifiers & Profiles**:

1. **Identifiers > App IDs > `com.primeprintco.app`:** tick **Push Notifications** and **Sign in with Apple**
   (enable as a primary App ID). Save.
2. **Identifiers > + > Services IDs:** description `Prime Printing`, identifier `com.primeprintco.web`. Open it,
   tick **Sign in with Apple > Configure**: primary App ID `com.primeprintco.app`, domain `primekw.net`, return
   URL `https://primekw.net/auth/apple/callback`. Save.
3. **Services > Sign in with Apple for Email Communication:** add the domain `primekw.net` and the address
   `sales@primekw.net`. Without this, customers who hide their email never receive our emails.
4. **Keys > +:** one key with **Apple Push Notifications service (APNs)** (Sandbox & Production) and **Sign in with
   Apple** (configure: primary App ID `com.primeprintco.app`). Download the `.p8` file (possible only once) and
   note the Key ID.

In the store admin, **Integrations > Website**:

- **Apple push (iPhone app):** Key ID, Team ID, the whole text of the `.p8` file, **Builds = production** (TestFlight
  and App Store builds both use production). Save, then **Test connection**.
- **Apple sign-in:** Services ID `com.primeprintco.web`, the other boxes stay empty (it uses the same key). Save,
  then **Test connection**. The button then shows on the website.

## Steps on the Mac

```sh
cd ios-app
npm install @capacitor/haptics@^7 @capacitor-community/apple-sign-in@^7.1.0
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
3. **Entitlements:** copy `App.entitlements` (this folder) over `ios-app/ios/App/App/App.entitlements`. It adds Sign in
   with Apple next to push.
4. Sync and open:

   ```sh
   npx cap sync ios
   npx cap open ios
   ```
5. In Xcode: select the **App** target > **General**, set **Version** 1.2 and **Build** 3 (the current app is 1.1, build 2).
   Check that **Signing & Capabilities** lists **Push Notifications** and **Sign in with Apple** with no red message.
6. **Product > Archive**, then **Distribute App > App Store Connect > Upload**.
7. In App Store Connect: send the build to **TestFlight** first, try it on your phone, then submit it for review.

## How to check it works

1. Install the new build (TestFlight), open the app, place a test order (the test code from Integrations works).
2. Allow notifications when the app asks after the order.
3. In the admin, mark the order **Completed**. Within seconds the phone shows "Your order PP-xxxxx is complete";
   tapping it opens the order.
4. Account > Profile in the app shows **Order notifications: On for this phone**.

5. Sign out, then tap **Continue with Apple**: the phone's own sheet opens and you return signed in.
6. Account > Profile > delete account with a test Apple account: the app disappears from iPhone Settings > your name >
   Sign in with Apple (our server tells Apple to revoke it).
