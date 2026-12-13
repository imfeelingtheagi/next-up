import Cocoa
import WebKit
@preconcurrency import UserNotifications
import ServiceManagement
import UniformTypeIdentifiers

@MainActor
final class AppDelegate:NSObject,NSApplicationDelegate,WKNavigationDelegate,WKUIDelegate,WKScriptMessageHandlerWithReply,UNUserNotificationCenterDelegate {
 let integrations=MacIntegrations()
 var window:NSWindow!;var web:WKWebView!;var statusItem:NSStatusItem!;var child:Process?;var serverURL:URL?;var pollTimer:Timer?;var output="";var signature="";var quitting=false
 let dataURL=FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0].appendingPathComponent("Next Up",isDirectory:true)
 func applicationDidFinishLaunching(_ notification:Notification){
  if let existing=NSRunningApplication.runningApplications(withBundleIdentifier:Bundle.main.bundleIdentifier!).first(where:{$0.processIdentifier != ProcessInfo.processInfo.processIdentifier}){existing.activate(options:[.activateAllWindows]);NSApp.terminate(nil);return}
  NSApp.setActivationPolicy(.regular);UNUserNotificationCenter.current().delegate=self
  makeMenus();makeWindow();startBackend()
  NSWorkspace.shared.notificationCenter.addObserver(self,selector:#selector(woke),name:NSWorkspace.didWakeNotification,object:nil)
 }
 func makeMenus(){
  let main=NSMenu();let application=NSMenuItem();main.addItem(application);let menu=NSMenu();application.submenu=menu
  menu.addItem(withTitle:"About Next Up",action:#selector(NSApplication.orderFrontStandardAboutPanel(_:)),keyEquivalent:"")
  menu.addItem(.separator());menu.addItem(withTitle:"Settings…",action:#selector(showSettings),keyEquivalent:",").target=self
  menu.addItem(.separator());menu.addItem(withTitle:"Hide Next Up",action:#selector(NSApplication.hide(_:)),keyEquivalent:"h");menu.addItem(withTitle:"Quit Next Up",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
  let edit=NSMenuItem(title:"Edit",action:nil,keyEquivalent:"");let edits=NSMenu(title:"Edit");edit.submenu=edits
  for (name,selector,key) in [("Undo","undo:","z"),("Cut","cut:","x"),("Copy","copy:","c"),("Paste","paste:","v"),("Select All","selectAll:","a")]{edits.addItem(withTitle:name,action:Selector(selector),keyEquivalent:key)};main.addItem(edit);installGuideMenu(main);NSApp.mainMenu=main
  statusItem=NSStatusBar.system.statusItem(withLength:NSStatusItem.squareLength);statusItem.button?.image=NSImage(systemSymbolName:"play.tv",accessibilityDescription:"Next Up");statusItem.button?.toolTip="Next Up — your TV and movie guide"
  let statusMenu=NSMenu();statusMenu.addItem(withTitle:"Open Next Up",action:#selector(showWindow),keyEquivalent:"").target=self;statusMenu.addItem(withTitle:"What changed",action:#selector(showActivity),keyEquivalent:"").target=self;statusMenu.addItem(withTitle:"Settings…",action:#selector(showSettings),keyEquivalent:"").target=self;statusMenu.addItem(.separator());statusMenu.addItem(withTitle:"Quit Next Up",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q");statusItem.menu=statusMenu
 }
 func makeWindow(){
  let config=WKWebViewConfiguration();config.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"desktop")
  web=WKWebView(frame:.zero,configuration:config);web.navigationDelegate=self;web.uiDelegate=self;web.setValue(false,forKey:"drawsBackground")
  window=NSWindow(contentRect:NSRect(x:0,y:0,width:1320,height:900),styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
  window.title="Next Up";window.minSize=NSSize(width:840,height:650);window.backgroundColor=NSColor(calibratedRed:0.067,green:0.078,blue:0.071,alpha:1);window.isReleasedWhenClosed=false;window.contentView=web;window.setFrameAutosaveName("NextUpWindow");window.center();showWindow()
  web.loadHTMLString("<html style='background:#111412;color:#dfedac;font:16px -apple-system'><body style='display:grid;place-items:center;height:90vh'><p>Getting your lineup ready…</p></body></html>",baseURL:nil)
 }
 func startBackend(){
  guard let resources=Bundle.main.resourceURL else{return}
  let p=Process();p.executableURL=resources.appendingPathComponent("node");p.arguments=[resources.appendingPathComponent("app/local/server.mjs").path];p.currentDirectoryURL=resources.appendingPathComponent("app")
  var env=ProcessInfo.processInfo.environment;env["NEXT_UP_PORT"]="0";env["NEXT_UP_DESKTOP"]="1";env["NEXT_UP_DATA_DIR"]=dataURL.path
  if let config=try? Data(contentsOf:resources.appendingPathComponent("config.json")),let object=try? JSONSerialization.jsonObject(with:config) as? [String:Any],let legacy=object["legacyDatabasePath"] as? String{env["NEXT_UP_IMPORT_DB"]=legacy}
  p.environment=env;let stdout=Pipe();p.standardOutput=stdout
  try? FileManager.default.createDirectory(at:dataURL,withIntermediateDirectories:true)
  let logURL=dataURL.appendingPathComponent("app.log");if !FileManager.default.fileExists(atPath:logURL.path){FileManager.default.createFile(atPath:logURL.path,contents:nil)}
  let log=try? FileHandle(forWritingTo:logURL);_ = try? log?.seekToEnd();p.standardError=log ?? FileHandle.nullDevice
  stdout.fileHandleForReading.readabilityHandler={handle in let bytes=handle.availableData;guard !bytes.isEmpty,let text=String(data:bytes,encoding:.utf8) else{return};DispatchQueue.main.async{self.output+=text;while let range=self.output.range(of:"\n"){let line=String(self.output[..<range.lowerBound]);self.output.removeSubrange(...range.lowerBound);if let data=line.data(using:.utf8),let message=try? JSONSerialization.jsonObject(with:data) as? [String:Any],message["event"] as? String=="ready",let url=message["url"] as? String,let parsed=URL(string:url){self.ready(parsed)}}}}
  p.terminationHandler={process in DispatchQueue.main.async{if !self.quitting{let alert=NSAlert();alert.messageText="Next Up’s local service stopped";alert.informativeText="Your data is saved. Quit and reopen Next Up to restart it. Details are in the app.log file in your data folder.";alert.addButton(withTitle:"Show data folder");alert.addButton(withTitle:"OK");if alert.runModal() == .alertFirstButtonReturn{NSWorkspace.shared.open(self.dataURL)}}}}
  child=p;do{try p.run()}catch{let alert=NSAlert(error:error);alert.runModal()}
 }
 func ready(_ url:URL){guard serverURL==nil else{return};serverURL=url;web.load(URLRequest(url:url));poll();pollTimer=Timer.scheduledTimer(withTimeInterval:30,repeats:true){_ in DispatchQueue.main.async{self.poll()}}}
 @objc func showWindow(){window?.makeKeyAndOrderFront(nil);NSApp.activate(ignoringOtherApps:true)}
 func navigate(_ tab:String){showWindow();let escaped=String(data:try! JSONSerialization.data(withJSONObject:[tab]),encoding:.utf8)!;web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('next-up-tab',{detail:\(escaped)[0]}))",completionHandler:nil)}
 @objc func showSettings(){navigate("settings")};@objc func showActivity(){navigate("activity")}
 @objc func woke(){guard let base=serverURL else{return};URLSession.shared.dataTask(with:base.appendingPathComponent("api/shows").appending(queryItems:[URLQueryItem(name:"refresh",value:"1")])){_,_,_ in DispatchQueue.main.async{self.poll()}}.resume()}
 func applicationDidBecomeActive(_ notification:Notification){if serverURL != nil{signature="";poll()}}
 func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool)->Bool{showWindow();return true}
 func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool{return false}
 func applicationWillTerminate(_ notification:Notification){quitting=true;pollTimer?.invalidate();child?.terminate()}
 func poll(){
  guard let base=serverURL else{return}
  var request=URLRequest(url:base.appendingPathComponent("api/desktop-state"));request.timeoutInterval=8
  URLSession.shared.dataTask(with:request){data,_,_ in guard let data=data,let object=try? JSONSerialization.jsonObject(with:data) as? [String:Any] else{return};DispatchQueue.main.async{let count=object["unreadActivity"] as? Int ?? 0;NSApp.dockTile.badgeLabel=count > 0 ? String(count) : nil;self.integrations.refresh(object,owner:self);self.schedule(object["reminders"] as? [[String:Any]] ?? [])}}.resume()
 }
 func schedule(_ reminders:[[String:Any]]){
  let next=String(data:(try? JSONSerialization.data(withJSONObject:reminders,options:[.sortedKeys])) ?? Data(),encoding:.utf8) ?? ""
  if next==signature{return};signature=next
  let center=UNUserNotificationCenter.current();center.getNotificationSettings{settings in
   guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else{return}
   center.getPendingNotificationRequests{requests in center.removePendingNotificationRequests(withIdentifiers:requests.filter{$0.identifier.hasPrefix("release-")}.map{$0.identifier})
    let iso=ISO8601DateFormatter();iso.formatOptions=[.withInternetDateTime,.withFractionalSeconds]
    for item in reminders{
     guard let id=item["id"] as? String,let stamp=item["fireAt"] as? String,let date=iso.date(from:stamp),date>Date() else{continue}
     let content=UNMutableNotificationContent();content.title=item["title"] as? String ?? "Next Up";content.body=item["body"] as? String ?? "";content.sound = .default;content.userInfo=["showId":item["showId"] ?? 0]
     let components=Calendar.current.dateComponents([.year,.month,.day,.hour,.minute,.second],from:date)
     center.add(UNNotificationRequest(identifier:"release-"+id,content:content,trigger:UNCalendarNotificationTrigger(dateMatching:components,repeats:false)))
    }
   }
  }
 }
 func nativeStatus(_ reply:@escaping(Any?,String?)->Void){UNUserNotificationCenter.current().getNotificationSettings{settings in DispatchQueue.main.async{let state:String;switch settings.authorizationStatus{case .authorized:state="authorized";case .denied:state="denied";case .provisional:state="provisional";default:state="notDetermined"};reply(["notifications":state,"loginEnabled":SMAppService.mainApp.status == .enabled,"loginNeedsApproval":SMAppService.mainApp.status == .requiresApproval],nil)}}}
 func subscriptionAction(_ action:String,show:Any?,reply:@escaping(Any?,String?)->Void){
  guard var url=serverURL?.appendingPathComponent("api/subscription") else{reply(nil,"The local calendar is not ready.");return}
  if let id=show as? Int,id>0{url=url.appending(queryItems:[URLQueryItem(name:"show",value:String(id))])}
  URLSession.shared.dataTask(with:url){data,_,error in
   guard let data=data,let value=try? JSONSerialization.jsonObject(with:data) as? [String:Any],value["available"] as? Bool==true,let text=value[action=="copySubscription" ? "url":"webcalUrl"] as? String,let target=URL(string:text) else{DispatchQueue.main.async{reply(nil,"The local calendar feed is unavailable. Quit other copies of Next Up and reopen the app.")};return}
   DispatchQueue.main.async{
    if action=="copySubscription"{NSPasteboard.general.clearContents();NSPasteboard.general.setString(text,forType:.string);reply(["copied":true],nil)}
    else if let calendar=NSWorkspace.shared.urlForApplication(withBundleIdentifier:"com.apple.iCal"){NSWorkspace.shared.open([target],withApplicationAt:calendar,configuration:NSWorkspace.OpenConfiguration()){application,error in DispatchQueue.main.async{reply(["opened":application != nil],error?.localizedDescription)}}}
    else{reply(nil,"Apple Calendar was not found. Use Copy subscription link to add it manually.")}
   }
  }.resume()
 }
 func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping(Any?,String?)->Void){
  guard message.frameInfo.isMainFrame,let base=serverURL,let origin=message.frameInfo.request.url,origin.host==base.host,origin.port==base.port,let body=message.body as? [String:Any],let action=body["action"] as? String else{replyHandler(nil,"This action is available only in the local app.");return}
  switch action{
  case "subscribeCalendar","copySubscription":subscriptionAction(action,show:body["show"],reply:replyHandler)
  case "updates":integrations.checkUpdates(manual:true,reply:replyHandler)
  case "status":nativeStatus(replyHandler)
  case "sync":signature="";poll();replyHandler(["ok":true],nil)
  case "setLogin":do{if body["enabled"] as? Bool==true{try SMAppService.mainApp.register()}else{try SMAppService.mainApp.unregister()};nativeStatus(replyHandler)}catch{replyHandler(nil,error.localizedDescription)}
  case "requestNotifications":UNUserNotificationCenter.current().requestAuthorization(options:[.alert,.sound,.badge]){granted,error in DispatchQueue.main.async{self.signature="";self.poll();replyHandler(["granted":granted],error?.localizedDescription)}}
  case "testNotification":UNUserNotificationCenter.current().getNotificationSettings{settings in guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else{replyHandler(nil,"Allow notifications in System Settings first.");return};let content=UNMutableNotificationContent();content.title="You’re all set for the next chapter.";content.body="Next Up can remind you about episodes and season premieres.";content.sound = .default;UNUserNotificationCenter.current().add(UNNotificationRequest(identifier:"test-nextup",content:content,trigger:UNTimeIntervalNotificationTrigger(timeInterval:3,repeats:false))){error in replyHandler(["ok":error==nil],error?.localizedDescription)}}
  case "revealData":NSWorkspace.shared.open(dataURL);replyHandler(["ok":true],nil)
  case "saveFile":guard let filename=body["filename"] as? String,let content=body["content"] as? String,content.utf8.count<13*1024*1024 else{replyHandler(nil,"Invalid export.");return};let panel=NSSavePanel();panel.nameFieldStringValue=URL(fileURLWithPath:filename).lastPathComponent;panel.allowedContentTypes=filename.hasSuffix(".ics") ? [UTType(filenameExtension:"ics") ?? .data] : [.json];panel.beginSheetModal(for:window){response in if response == .OK,let url=panel.url{do{try Data(content.utf8).write(to:url,options:.atomic);replyHandler(["saved":true],nil)}catch{replyHandler(nil,error.localizedDescription)}}else{replyHandler(["cancelled":true],nil)}}
  default:replyHandler(nil,"Unknown app action.")
  }
 }
 func webView(_ webView:WKWebView,decidePolicyFor navigationAction:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){guard let url=navigationAction.request.url else{decisionHandler(.cancel);return};if url.scheme=="about"||(url.host==serverURL?.host&&url.port==serverURL?.port){decisionHandler(.allow)}else{if url.scheme=="https"{NSWorkspace.shared.open(url)};decisionHandler(.cancel)}}
 func webView(_ webView:WKWebView,createWebViewWith configuration:WKWebViewConfiguration,for navigationAction:WKNavigationAction,windowFeatures:WKWindowFeatures)->WKWebView?{if let url=navigationAction.request.url,url.scheme=="https"{NSWorkspace.shared.open(url)};return nil}
 func webView(_ webView:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping([URL]?)->Void){let panel=NSOpenPanel();panel.allowedContentTypes=[.json];panel.allowsMultipleSelection=false;panel.beginSheetModal(for:window){result in completionHandler(result == .OK ? panel.urls:nil)}}
 nonisolated func userNotificationCenter(_ center:UNUserNotificationCenter,willPresent notification:UNNotification,withCompletionHandler completionHandler:@escaping(UNNotificationPresentationOptions)->Void){completionHandler([.banner,.sound,.list])}
 nonisolated func userNotificationCenter(_ center:UNUserNotificationCenter,didReceive response:UNNotificationResponse,withCompletionHandler completionHandler:@escaping()->Void){DispatchQueue.main.async{self.showWindow();if let id=response.notification.request.content.userInfo["showId"] as? Int,id>0{self.web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('next-up-show',{detail:\(id)}))",completionHandler:nil)}else{self.navigate((response.notification.request.content.userInfo["showId"] as? Int)==(-1) ? "activity" : "calendar")};completionHandler()}}
}
@main
struct NextUpMain {
 @MainActor static func main(){if CommandLine.arguments.contains("--quit"){for running in NSRunningApplication.runningApplications(withBundleIdentifier:Bundle.main.bundleIdentifier ?? "dev.nextup.local"){if running.processIdentifier != ProcessInfo.processInfo.processIdentifier{running.terminate()}};return};let app=NSApplication.shared;let delegate=AppDelegate();app.delegate=delegate;withExtendedLifetime(delegate){app.run()}}
}
