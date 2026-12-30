package cn.niko.tripbook;

import android.graphics.Rect;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.text.Editable;
import android.text.InputFilter;
import android.text.InputType;
import android.text.TextWatcher;
import android.text.method.PasswordTransformationMethod;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import static cn.niko.tripbook.Kit.*;

/** Shared by native sign-in, service configuration and account sheets. Input
 * values live only in their views. Never persist a draft or expose secrets to
 * Android's autofill/content-capture services. */
final class AccountFields {
    private AccountFields(){}
    private static final class Validation {
        final TextView error;
        final Runnable paint;
        Validation(TextView error,Runnable paint){this.error=error;this.paint=paint;}
    }

    private static String icon(String label){
        if(label.contains("密码")||label.contains("密钥"))return "lock";
        if(label.contains("码"))return "ticket";
        if(label.contains("地址"))return "server";
        if(label.contains("设备"))return "devices";
        if(label.contains("天数"))return "calendar";
        if(label.contains("人数"))return "companions";
        if(label.contains("每日次数"))return label.contains("高德")?"weather":"spark";
        return "person";
    }

    static EditText add(SyncPanel panel,LinearLayout group,String name,String value,String hint,int length,boolean secret){
        Kit k=panel.k;
        boolean compact=name.equals(hint);
        TextView label=compact?null:k.text(name,13,INK,true);
        if(label!=null)k.add(group,label,12);
        LinearLayout box=k.row();
        box.setMinimumHeight(k.dp(compact?54:48));
        box.setPadding(k.dp(14),0,k.dp(4),0);
        ImageView mark=k.icon(icon(name),19,MUTED);
        box.addView(mark,k.dp(19),k.dp(19));
        TextView error=k.text("",13,RED,true);
        error.setVisibility(View.GONE);
        error.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        EditText field=new EditText(k.ctx);
        field.setId(View.generateViewId());
        if(label!=null)label.setLabelFor(field.getId());
        field.setTextColor(INK);field.setTextSize(16);field.setHintTextColor(MUTED);
        field.setSingleLine();field.setSaveEnabled(false);
        field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        if(Build.VERSION.SDK_INT>=29)field.setImportantForContentCapture(View.IMPORTANT_FOR_CONTENT_CAPTURE_NO);
        int variation=secret?InputType.TYPE_TEXT_VARIATION_PASSWORD:
                name.contains("地址")?InputType.TYPE_TEXT_VARIATION_URI:0;
        field.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS|variation);
        field.setImeOptions(EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING|EditorInfo.IME_FLAG_NO_EXTRACT_UI|EditorInfo.IME_ACTION_DONE);
        if(length>0)field.setFilters(new InputFilter[]{new InputFilter.LengthFilter(length)});
        field.setText(value);field.setHint(hint);field.setContentDescription(name);
        field.setBackground(null);field.setMinHeight(k.dp(48));
        field.setPadding(k.dp(10),k.dp(9),k.dp(6),k.dp(9));
        k.flex(box,field);
        Runnable paint=()->{
            boolean invalid=error.getVisibility()==View.VISIBLE,focus=field.hasFocus();
            int color=invalid?RED:focus?BLUE:MUTED;
            GradientDrawable outline=k.shape(invalid?0xfffff6f2:focus?WHITE:BG,13);
            outline.setStroke(k.dp(1),invalid||focus?color:LINE);
            box.setBackground(outline);mark.setColorFilter(color);
            if(label!=null)label.setTextColor(invalid||focus?color:INK);
        };
        field.setTag(new Validation(error,paint));
        field.setOnFocusChangeListener((v,on)->paint.run());
        field.addTextChangedListener(new TextWatcher(){
            public void beforeTextChanged(CharSequence val,int start,int count,int after){}
            public void onTextChanged(CharSequence val,int start,int before,int count){}
            public void afterTextChanged(Editable value){
                if(error.getVisibility()==View.VISIBLE){
                    error.setVisibility(View.GONE);error.setText("");paint.run();
                }
            }
        });
        box.setOnClickListener(v->{
            field.requestFocus();
            field.getContext().getSystemService(android.view.inputmethod.InputMethodManager.class)
                    .showSoftInput(field,android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT);
        });
        if(secret&&name.contains("密码")){
            ImageView eye=k.icon("eye",21,MUTED);
            eye.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
            k.pad(eye,13);eye.setContentDescription("显示"+name);
            panel.hit(eye,()->{
                int cursor=field.getSelectionEnd();
                boolean visible=field.getTransformationMethod()!=null;
                field.setTransformationMethod(visible?null:PasswordTransformationMethod.getInstance());
                if(cursor>=0)field.setSelection(Math.min(cursor,field.length()));
                eye.setImageResource(visible?R.drawable.tb_eyeclosed:R.drawable.tb_eye);
                eye.setColorFilter(visible?BLUE:MUTED);
                eye.setContentDescription((visible?"隐藏":"显示")+name);
            });
            box.addView(eye,k.dp(48),k.dp(48));
        }
        k.add(group,box,compact?12:5);k.add(group,error,4);
        paint.run();
        return field;
    }

    static void problem(EditText field,String text){
        Validation validation=(Validation)field.getTag();
        TextView error=validation.error;
        error.setText(text);error.setVisibility(View.VISIBLE);
        field.requestFocus();
        // A focused field doesn't get a second onFocusChanged event.
        validation.paint.run();
        error.post(()->{
            if(error.isShown())error.requestRectangleOnScreen(new Rect(0,0,error.getWidth(),error.getHeight()),true);
        });
    }

    static void actions(Runnable submit,EditText... fields){
        for(int i=0;i<fields.length;i++){
            EditText field=fields[i];
            EditText next=i+1<fields.length?fields[i+1]:null;
            if(next!=null)field.setNextFocusForwardId(next.getId());
            int action=next==null?EditorInfo.IME_ACTION_DONE:EditorInfo.IME_ACTION_NEXT;
            field.setImeOptions(EditorInfo.IME_FLAG_NO_EXTRACT_UI|EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING|action);
            field.setOnEditorActionListener((v,id,event)->{
                if(event!=null){
                    if(event.getKeyCode()!=KeyEvent.KEYCODE_ENTER)return false;
                    if(event.getAction()!=KeyEvent.ACTION_DOWN||event.getRepeatCount()!=0)return true;
                }else if(id!=action&&id!=EditorInfo.IME_ACTION_GO&&id!=EditorInfo.IME_ACTION_DONE)return false;
                if(next!=null)next.requestFocus();else submit.run();
                return true;
            });
        }
    }
}
