// Paste these two methods inside `class AppDelegate` in ios-app/ios/App/App/AppDelegate.swift
// (anywhere between the class's opening `{` and its closing `}`, for example right after `applicationWillTerminate`).
//
// Why: the Push Notifications plugin only receives the phone's token when the AppDelegate hands it over.
// Without these two methods the app can ask for permission but the site never gets the token, so no
// notification can be sent to that phone.

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }
