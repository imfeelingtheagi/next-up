import Cocoa
import WebKit
import CoreSpotlight
import CryptoKit
import UniformTypeIdentifiers
@preconcurrency import UserNotifications

extension AppDelegate {
    func installGuideMenu(_ menu: NSMenu) {
        let item = NSMenuItem(title: "Go", action: nil, keyEquivalent: "")
        let navigation = NSMenu(title: "Go")
        item.submenu = navigation
        let commands = [
            ("Search and Add…", "search", "k"), ("Refresh Dates", "refresh", "r"),
            ("Home", "overview", "1"), ("Watchlist", "watch", "2"), ("Calendar", "calendar", "3"),
            ("Discover", "recommendations", "4"), ("My Library", "shows", "5"),
            ("History", "history", "6"), ("Updates", "activity", "7"), ("Settings", "settings", "8")
        ]
        for (name, tab, key) in commands {
            let command = navigation.addItem(withTitle: name, action: #selector(go(_:)), keyEquivalent: key)
            command.representedObject = tab
            command.target = self
        }
        menu.addItem(item)
        menu.items.first?.submenu?.insertItem(withTitle: "Check for Updates…", action: #selector(checkRelease), keyEquivalent: "", at: 1).target = self
    }
    @objc func checkRelease() {
        integrations.checkUpdates(manual: true) { result, error in
            if let message = error ?? (result as? [String:String])?["message"], !message.isEmpty {
                let alert = NSAlert()
                alert.messageText = "Next Up"
                alert.informativeText = message
                alert.runModal()
            }
        }
    }
    @objc func go(_ sender: NSMenuItem) {
        if let tab = sender.representedObject as? String { navigate(tab) }
    }
    @objc func openRelease(_ sender: NSMenuItem) { openTitle(sender.tag) }
    @objc func openWidgetRelease(_ sender: NSButton) { openTitle(sender.tag) }
    func openTitle(_ id: Int) {
        showWindow()
        if id <= 0 { navigate("calendar"); return }
        if serverURL == nil || web.isLoading {
            integrations.pending = id
        } else {
            web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('next-up-show',{detail:\(id)}))",completionHandler:nil)
        }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if let id = integrations.pending, webView.url?.port == serverURL?.port, serverURL != nil {
            integrations.pending = nil
            openTitle(id)
        }
    }
    func application(_ application: NSApplication, continue userActivity: NSUserActivity,
                     restorationHandler: @escaping ([NSUserActivityRestoring]) -> Void) -> Bool {
        guard userActivity.activityType == CSSearchableItemActionType,
              let identifier = userActivity.userInfo?[CSSearchableItemActivityIdentifier] as? String,
              identifier.hasPrefix("nextup-"), let id = Int(identifier.dropFirst(7)) else {return false}
        openTitle(id)
        return true
    }
}

@MainActor final class MacIntegrations {
    var pending: Int?
    private var panel: NSPanel?
    private var panelKey = ""
    private var searchKey = ""
    private var menuKey = ""
    private var checking = false
    private let prefs = UserDefaults.standard
    private let domain = "dev.nextup.local.library"
    private var updatingIndex = false

    func refresh(_ state: [String:Any], owner: AppDelegate) {
        let week = state["week"] as? [[String:Any]] ?? []
        let today = week.filter { $0["today"] as? Bool == true }
        let fingerprint = String(describing:try? JSONSerialization.data(withJSONObject:week,options:.sortedKeys).base64EncodedString())
        if menuKey != fingerprint, let menu = owner.statusItem.menu {
            menuKey = fingerprint
            while menu.items.first?.identifier?.rawValue == "release" {menu.removeItem(at:0)}
            func insert(_ item:NSMenuItem) {
                item.identifier = NSUserInterfaceItemIdentifier("release")
                menu.insertItem(item,at:0)
            }
            insert(.separator())
            if today.count > 7 {
                let more = NSMenuItem(title:"All \(today.count) releases…",action:#selector(AppDelegate.openRelease(_:)),keyEquivalent:"")
                more.target = owner
                insert(more)
            }
            for row in today.prefix(7).reversed() {
                let item = NSMenuItem(title:line(row),action:#selector(AppDelegate.openRelease(_:)),keyEquivalent:"")
                item.tag = row["id"] as? Int ?? 0
                item.target = owner
                insert(item)
            }
            insert(NSMenuItem(title:today.isEmpty ? "No releases today" : "Today",action:nil,keyEquivalent:""))
        }
        if state["widget"] as? Bool == true {
            if panelKey != fingerprint {
                panelKey = fingerprint
                desktopPanel(week,owner:owner)
            }
        } else {
            panel?.orderOut(nil)
            panelKey = ""
        }
        syncIndex(state["spotlight"] as? [[String:Any]] ?? [])
        let cursor = prefs.integer(forKey:"lastActivity")
        let latest = state["latest"] as? Int ?? 0
        if latest > cursor {
            let alerts = state["alerts"] as? [[String:Any]] ?? []
            for event in alerts where (event["id"] as? Int ?? 0)>cursor {
                let content = UNMutableNotificationContent()
                content.title = event["title"] as? String ?? "Next Up"
                content.body = event["body"] as? String ?? ""
                content.sound = .default
                content.userInfo = ["showId":event["kind"] as? String=="people" ? -1 : (event["showId"] as? Int ?? 0)]
                let identifier = "change-\(event["id"] as? Int ?? 0)"
                UNUserNotificationCenter.current().add(UNNotificationRequest(identifier:identifier,content:content,trigger:nil))
            }
            prefs.set(latest,forKey:"lastActivity")
        }
        if state["updates"] as? Bool == true && Date().timeIntervalSince1970 - prefs.double(forKey:"lastReleaseCheck") > 86400 {
            checkUpdates(manual:false){_,_ in}
        }
    }
    private func line(_ row:[String:Any])->String {
        let name = row["name"] as? String ?? ""
        let detail = row["detail"] as? String ?? ""
        let platform = row["platform"] as? String ?? ""
        return "\(name)  ·  \(detail)  ·  \(platform)"
    }
    private func desktopPanel(_ week:[[String:Any]],owner:AppDelegate){
        let frame = NSScreen.main?.visibleFrame ?? .zero
        let window = panel ?? NSPanel(contentRect:NSRect(x:frame.maxX-360,y:frame.maxY-254,width:336,height:230),styleMask:[.nonactivatingPanel,.titled,.fullSizeContentView],backing:.buffered,defer:false)
        if panel == nil {
            panel = window
            window.title = "Next Up"
            window.titleVisibility = .hidden
            window.titlebarAppearsTransparent = true
            window.level = NSWindow.Level(rawValue:Int(CGWindowLevelForKey(.desktopIconWindow))+1)
            window.collectionBehavior = [.canJoinAllSpaces,.stationary,.ignoresCycle]
            window.hidesOnDeactivate = false
            window.isMovableByWindowBackground = true
            window.setFrameAutosaveName("Next Up Desktop Guide")
            window.isReleasedWhenClosed = false
        }
        let content = NSVisualEffectView(frame:NSRect(x:0,y:0,width:336,height:230))
        content.material = .sidebar
        content.state = .active
        let heading = NSTextField(labelWithString:week.isEmpty ? "Next Up · No releases this week" : "Next Up · Next seven days")
        heading.font = .systemFont(ofSize:16,weight:.semibold)
        heading.frame = NSRect(x:18,y:187,width:300,height:24)
        content.addSubview(heading)
        for (index,row) in week.prefix(5).enumerated() {
            let date = (row["today"] as? Bool == true) ? "Today" : String((row["date"] as? String ?? "").suffix(5))
            let button = NSButton(title:date+"   "+line(row),target:owner,action:#selector(AppDelegate.openWidgetRelease(_:)))
            button.isBordered = false
            button.alignment = .left
            button.lineBreakMode = .byTruncatingTail
            button.tag = row["id"] as? Int ?? 0
            button.toolTip = button.title
            button.frame = NSRect(x:18,y:150-32*index,width:300,height:30)
            content.addSubview(button)
        }
        window.contentView = content
        window.orderFrontRegardless()
    }

    private func syncIndex(_ rows:[[String:Any]]){
        let key = String(describing:try? JSONSerialization.data(withJSONObject:rows,options:.sortedKeys).base64EncodedString())
        guard !updatingIndex, key != searchKey, CSSearchableIndex.isIndexingAvailable() else {return}
        if rows.isEmpty && !prefs.bool(forKey:"spotlightUsed") {searchKey=key;return}
        updatingIndex = true
        Task {
            defer {updatingIndex=false}
            do {
                let index = CSSearchableIndex.default()
                try await index.deleteSearchableItems(withDomainIdentifiers:[domain])
                if !rows.isEmpty {
                    prefs.set(true,forKey:"spotlightUsed")
                    let items:[CSSearchableItem] = rows.compactMap { row in
                        guard let id=row["id"] as? Int,let name=row["name"] as? String else{return nil}
                        let attributes = CSSearchableItemAttributeSet(contentType:.content)
                        attributes.title = name
                        attributes.contentDescription = "Next Up · "+(row["platform"] as? String ?? "")
                        return CSSearchableItem(uniqueIdentifier:"nextup-\(id)",domainIdentifier:domain,attributeSet:attributes)
                    }
                    try await index.indexSearchableItems(items)
                } else {prefs.set(false,forKey:"spotlightUsed")}
                searchKey = key
            } catch {NSLog("Next Up could not update Spotlight.")}
        }
    }

    func checkUpdates(manual:Bool,reply:@escaping(Any?,String?)->Void){
        guard !checking else {reply(["message":"Already checking for updates."],nil);return}
        checking = true
        prefs.set(Date().timeIntervalSince1970,forKey:"lastReleaseCheck")
        Task {
            defer {checking=false}
            do {
                let repo = "imfeelingtheagi/next-up"
                let address = URL(string:"https://api.github.com/repos/"+repo+"/releases/latest")!
                let (data,response) = try await URLSession.shared.data(from:address)
                guard (response as? HTTPURLResponse)?.statusCode==200,
                      let info=try JSONSerialization.jsonObject(with:data) as? [String:Any],
                      let tag=info["tag_name"] as? String,tag.range(of:"^v[0-9.]+$",options:.regularExpression) != nil,
                      let body=info["body"] as? String,
                      let match=body.range(of:#"Mac app bundle version [0-9]+\.[0-9]+\.[0-9]+"#,options:.regularExpression),
                      let version=body[match].split(separator:" ").last,
                      let current=Bundle.main.object(forInfoDictionaryKey:"CFBundleShortVersionString") as? String
                else {throw URLError(.cannotParseResponse)}
                if current.compare(String(version),options:.numeric) != .orderedAscending {
                    reply(["message":"Your installed version \(current) is up to date."],nil)
                    return
                }
                if !manual && prefs.string(forKey:"offeredVersion")==String(version){reply(["message":""],nil);return}
                prefs.set(String(version),forKey:"offeredVersion")
                let prompt=NSAlert()
                prompt.messageText="Next Up \(version) is available"
                prompt.informativeText="Download the Mac installer from GitHub and verify its checksum before opening it?"
                prompt.addButton(withTitle:"Download")
                prompt.addButton(withTitle:"Later")
                guard prompt.runModal() == .alertFirstButtonReturn else {reply(["message":""],nil);return}
                let path="https://github.com/"+repo+"/releases/download/"+tag+"/Next-Up-macOS-arm64.dmg"
                let (checksum,_) = try await URLSession.shared.data(from:URL(string:path+".sha256")!)
                let (temporary,result) = try await URLSession.shared.download(from:URL(string:path)!)
                let actual = SHA256.hash(data:try Data(contentsOf:temporary,options:.mappedIfSafe)).map{String(format:"%02x",$0)}.joined()
                guard (result as? HTTPURLResponse)?.statusCode==200, String(data:checksum,encoding:.utf8)?.split(separator:" ").first==Substring(actual) else {throw URLError(.cannotDecodeContentData)}
                let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
                try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
                let dmg=folder.appendingPathComponent("Next-Up-macOS-arm64.dmg")
                try FileManager.default.moveItem(at:temporary,to:dmg)
                guard NSWorkspace.shared.open(dmg) else {throw URLError(.cannotOpenFile)}
                reply(["message":"Checksum verified. Drag Next Up into Applications to update."],nil)
            } catch {reply(nil,"Couldn’t check or verify the GitHub release. "+error.localizedDescription)}
        }
    }
}
