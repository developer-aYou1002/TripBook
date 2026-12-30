package cn.niko.tripbook;

import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.method.LinkMovementMethod;
import android.text.style.ClickableSpan;
import android.view.View;
import android.widget.TextView;
import android.widget.Toast;

/** Recheck persisted text on display. Never hand external URLs to the app's WebView. */
final class SearchLinks {
    static void show(TextView view,String note){
        SpannableStringBuilder body=new SpannableStringBuilder();
        int count=0;
        for(String line:note.split("\n")){
            if(body.length()>0)body.append('\n');
            String host=count<5?DeepSeekSearch.host(line):null;
            if(host==null){body.append(line);continue;}
            count++;
            int from=body.length();
            body.append(host).append(" ↗");
            body.setSpan(new ClickableSpan(){
                @Override public void onClick(View v){
                    new AlertDialog.Builder(v.getContext()).setTitle("在浏览器中打开 "+host+"？")
                        .setMessage(line).setNegativeButton("取消",null)
                        .setPositiveButton("打开",(d,i)->{
                            try{
                                v.getContext().startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(line))
                                    .addCategory(Intent.CATEGORY_BROWSABLE));
                            }catch(RuntimeException e){
                                Toast.makeText(v.getContext(),"无法打开网页",Toast.LENGTH_SHORT).show();
                            }
                        }).show();
                }
            },from,body.length(),Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        }
        view.setText(body);
        view.setLinkTextColor(Kit.LINK);
        if(count>0)view.setMovementMethod(LinkMovementMethod.getInstance());
    }
}
