import Cocoa
let folder=CommandLine.arguments[1]
for size in [16,32,64,128,256,512,1024]{
 let image=NSImage(size:NSSize(width:CGFloat(size),height:CGFloat(size)));image.lockFocus();let scale=CGFloat(size)/1024
 NSColor(calibratedRed:0.09,green:0.13,blue:0.08,alpha:1).setFill();NSBezierPath(roundedRect:NSRect(x:0,y:0,width:CGFloat(size),height:CGFloat(size)),xRadius:CGFloat(size)*0.22,yRadius:CGFloat(size)*0.22).fill()
 let circle=NSBezierPath(ovalIn:NSRect(x:200*scale,y:200*scale,width:624*scale,height:624*scale));circle.lineWidth=40*scale;NSColor(calibratedRed:0.87,green:0.93,blue:0.67,alpha:1).setStroke();circle.stroke()
 let triangle=NSBezierPath();triangle.move(to:NSPoint(x:430*scale,y:340*scale));triangle.line(to:NSPoint(x:690*scale,y:512*scale));triangle.line(to:NSPoint(x:430*scale,y:684*scale));triangle.close();NSColor(calibratedRed:0.87,green:0.93,blue:0.67,alpha:1).setFill();triangle.fill();image.unlockFocus()
 let rep=NSBitmapImageRep(data:image.tiffRepresentation!)!;let data=rep.representation(using:.png,properties:[:])!
 let names:[String];switch size{case 16:names=["icon_16x16.png"];case 32:names=["icon_16x16@2x.png","icon_32x32.png"];case 64:names=["icon_32x32@2x.png"];case 128:names=["icon_128x128.png"];case 256:names=["icon_128x128@2x.png","icon_256x256.png"];case 512:names=["icon_256x256@2x.png","icon_512x512.png"];default:names=["icon_512x512@2x.png"]}
 for name in names{try data.write(to:URL(fileURLWithPath:folder).appendingPathComponent(name))}
}
