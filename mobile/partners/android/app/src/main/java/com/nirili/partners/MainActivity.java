package com.nirili.partners;
import android.app.Activity;
import android.os.Bundle;
import android.content.Intent;
import android.net.Uri;
import android.webkit.*;
import android.view.ViewGroup;
import android.widget.*;
import android.graphics.Color;

public class MainActivity extends Activity {
 private static final String HOME="https://partners.nirilihotels.com/?app=pt-nirili";
 private WebView web;
 private ValueCallback<Uri[]> chooser;
 private LinearLayout root;
 private boolean trusted(Uri u){return "https".equals(u.getScheme())&&"partners.nirilihotels.com".equals(u.getHost())&&(u.getPort()==-1||u.getPort()==443);}
 private void openExternal(Uri u){try{String scheme=u.getScheme();if("https".equals(scheme)||"mailto".equals(scheme)||"tel".equals(scheme)||"whatsapp".equals(scheme))startActivity(new Intent(Intent.ACTION_VIEW,u));}catch(Exception e){Toast.makeText(this,"No app available for this link",Toast.LENGTH_SHORT).show();}}
 @Override public void onCreate(Bundle b){super.onCreate(b);
  getWindow().setStatusBarColor(Color.rgb(16,59,61));getWindow().setNavigationBarColor(Color.rgb(16,59,61));
  root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setBackgroundColor(Color.rgb(16,59,61));
  root.setOnApplyWindowInsetsListener((v,insets)->{v.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());return insets;});
  ProgressBar progress=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);root.addView(progress,new LinearLayout.LayoutParams(-1,5));
  web=new WebView(this);root.addView(web,new LinearLayout.LayoutParams(-1,0,1));setContentView(root);
  WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(true);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setUserAgentString(s.getUserAgentString()+" PT-nirili/1.0");
  CookieManager.getInstance().setAcceptCookie(true);CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
  web.setWebViewClient(new WebViewClient(){
   @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){Uri u=r.getUrl();if(trusted(u))return false;if(r.isForMainFrame())openExternal(u);return true;}
   @Override public void onPageFinished(WebView v,String url){CookieManager.getInstance().flush();}
   @Override public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError e){if(r.isForMainFrame())new android.app.AlertDialog.Builder(MainActivity.this).setTitle("Connection unavailable").setMessage("Check your internet connection and try again.").setPositiveButton("Retry",(d,w)->web.loadUrl(HOME)).setNegativeButton("Close",null).show();}
  });
  web.setWebChromeClient(new WebChromeClient(){
   @Override public void onProgressChanged(WebView v,int p){progress.setProgress(p);progress.setVisibility(p==100?android.view.View.GONE:android.view.View.VISIBLE);}
   @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> cb,FileChooserParams params){if(chooser!=null)chooser.onReceiveValue(null);chooser=cb;try{startActivityForResult(params.createIntent(),41);return true;}catch(Exception e){chooser.onReceiveValue(null);chooser=null;return false;}}
  });
  web.setDownloadListener((url,ua,disposition,mime,length)->{Uri uri=Uri.parse(url);if("https".equals(uri.getScheme()))openExternal(uri);});
  if(b==null||web.restoreState(b)==null)web.loadUrl(HOME);
 }
 @Override protected void onActivityResult(int request,int result,Intent data){super.onActivityResult(request,result,data);if(request==41&&chooser!=null){chooser.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result,data));chooser=null;}}
 @Override protected void onSaveInstanceState(Bundle out){web.saveState(out);super.onSaveInstanceState(out);}
 @Override protected void onPause(){CookieManager.getInstance().flush();super.onPause();}
 @Override public void onBackPressed(){if(web.canGoBack())web.goBack();else moveTaskToBack(true);}
}
