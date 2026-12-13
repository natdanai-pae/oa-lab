package local.oalab.webtest;

import android.app.Activity;
import android.os.Bundle;
import android.util.Log;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebChromeClient;
import android.webkit.ConsoleMessage;
import java.nio.charset.StandardCharsets;

public class Demo extends Activity {
    private WebView page;
    private static final String TAG="OALabLocal";
    private static final String readState =
        "(function(){var get=id=>document.getElementById(id);"+
        "var pass=document.querySelectorAll('.case .pass').length;"+
        "var fail=document.querySelectorAll('.case .fail').length;"+
        "if(pass+fail<6) return null;"+
        "get('report').scrollIntoView({block:'center'});"+
        "return {pass,fail,summary:get('summary').innerText,failed:get('failed').innerText,"+
        "cases:Array.from(document.querySelectorAll('.case')).map(c=>c.innerText),"+
        "userAgent:navigator.userAgent};})()";

    private void check() {
        page.evaluateJavascript(readState, value->{
            if (value==null || value.equals("null")) page.postDelayed(this::check,300);
            else Log.i(TAG, "RESULT "+value);
        });
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        page=new WebView(this);
        android.widget.FrameLayout layout=new android.widget.FrameLayout(this);
        layout.setBackgroundColor(0xff142839);
        layout.setOnApplyWindowInsetsListener((view,insets)->{
            android.graphics.Insets bars=insets.getInsets(android.view.WindowInsets.Type.systemBars());
            view.setPadding(bars.left,bars.top,bars.right,bars.bottom);
            return android.view.WindowInsets.CONSUMED;
        });
        layout.addView(page);
        setContentView(layout);
        page.getSettings().setJavaScriptEnabled(true);
        page.getSettings().setAllowFileAccess(false);
        page.getSettings().setAllowContentAccess(false);
        page.getSettings().setBlockNetworkLoads(true);
        page.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onConsoleMessage(ConsoleMessage msg) {
                Log.d(TAG,msg.lineNumber()+" "+msg.message());
                return true;
            }
        });
        page.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r){return true;}
            @Override public void onPageFinished(WebView w, String url){
                page.postVisualStateCallback(1, new WebView.VisualStateCallback() {
                    @Override public void onComplete(long id){
                        Log.i(TAG,"READY");
                        begin();
                    }
                });
            }
            private void begin(){
                page.postDelayed(()->page.evaluateJavascript(
                    "document.getElementById('launchLIFF').click()",v->{
                        page.postDelayed(()->page.evaluateJavascript(
                            "!document.getElementById('web').hidden && !!document.getElementById('profileName')",
                            shown->{
                                if(!"true".equals(shown)){ Log.e(TAG,"LIFF_FAILED"); return; }
                                Log.i(TAG,"FORM_OPEN");
                                page.postDelayed(()->page.evaluateJavascript(
                                    "document.getElementById('closeWeb').click();document.getElementById('run').click()",x->check()),2500);
                            }),300);
                    }),3200);
            }
        });
        try (java.io.InputStream in=getAssets().open("OA-Lab.html")){
            String html=new String(in.readAllBytes(),StandardCharsets.UTF_8);
            page.loadDataWithBaseURL("https://oa-lab.invalid/",html,"text/html","UTF-8",null);
        } catch (Exception e){ Log.e(TAG,e.toString()); finish(); }
    }
}
