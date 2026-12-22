import Foundation
import AppKit

// Passive process telemetry only. Never obtain mouse/keyboard events, window
// contents or titles. Discard notifications for all other applications.
let appID = "com.google.chrome.for.testing"
let ws = NSWorkspace.shared
let events = ws.notificationCenter
var activated = 0
var launched = 0
var terminated = 0
var samples = 0
var front = 0
var done = false
func note(_ name: Notification.Name, _ action: @escaping () -> Void) {
    _ = events.addObserver(forName:name, object:nil, queue:.main) { n in
        if let app = n.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication, app.bundleIdentifier == appID {
            action()
        }
    }
}
note(NSWorkspace.didActivateApplicationNotification) { activated += 1 }
note(NSWorkspace.didLaunchApplicationNotification) { launched += 1 }
note(NSWorkspace.didTerminateApplicationNotification) { terminated += 1 }
let timer = Timer.scheduledTimer(withTimeInterval:0.025, repeats:true) {_ in
    if let current = ws.frontmostApplication {
        samples += 1
        if current.bundleIdentifier == appID { front += 1 }
    }
}
let deadline = Date().addingTimeInterval(210)
DispatchQueue.global().async {
    _ = readLine()
    DispatchQueue.main.async { done = true }
}
print("ready")
fflush(stdout)
while !done && Date() < deadline {
    RunLoop.main.run(until:Date().addingTimeInterval(0.04))
}
timer.invalidate()
print("{\"activationEvents\":\(activated),\"launchEvents\":\(launched),\"terminationEvents\":\(terminated),\"frontSamples\":\(front),\"samples\":\(samples),\"complete\":\(done)}")
