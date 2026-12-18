import SwiftUI
import WebKit
@main struct PTNiriliApp: App { var body: some Scene { WindowGroup { PartnerView().ignoresSafeArea(edges: .bottom) } } }
struct PartnerView: UIViewRepresentable {
 func makeCoordinator() -> Coordinator { Coordinator() }
 func makeUIView(context: Context) -> WKWebView {
  let config = WKWebViewConfiguration(); config.websiteDataStore = .default
  config.applicationNameForUserAgent = "PT-nirili/1.0"
  let view = WKWebView(frame: .zero, configuration: config)
  view.navigationDelegate = context.coordinator; view.uiDelegate = context.coordinator
  view.allowsBackForwardNavigationGestures = true
  view.load(URLRequest(url: URL(string:"https://partners.nirilihotels.com/?app=pt-nirili")!))
  return view
 }
 func updateUIView(_ view: WKWebView, context: Context) {}
 class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
  func trusted(_ url: URL) -> Bool { url.scheme == "https" && url.host == "partners.nirilihotels.com" && (url.port == nil || url.port == 443) }
  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy)->Void) {
   guard let url=action.request.url else { decisionHandler(.cancel); return }
   if trusted(url) { decisionHandler(.allow); return }
   if action.targetFrame?.isMainFrame != false, ["https","mailto","tel","whatsapp"].contains(url.scheme ?? "") { UIApplication.shared.open(url) }
   decisionHandler(.cancel)
  }
  func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
   if let url=action.request.url { if trusted(url) { webView.load(action.request) } else if ["https","mailto","tel","whatsapp"].contains(url.scheme ?? "") { UIApplication.shared.open(url) } }; return nil
  }
 }
}
