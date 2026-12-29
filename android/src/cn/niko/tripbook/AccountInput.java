package cn.niko.tripbook;

import java.util.Locale;

/** Android-independent form rules. Passwords are passed verbatim to the API. */
final class AccountInput {
    private AccountInput() {}
    private static boolean space(char c){
        return Character.isWhitespace(c)||Character.isSpaceChar(c)||c==0xfeff;
    }
    static String trim(String value){
        int start=0,end=value.length();
        while(start<end&&space(value.charAt(start)))start++;
        while(end>start&&space(value.charAt(end-1)))end--;
        return value.substring(start,end);
    }
    static boolean username(String name){
        return name.matches("[a-zA-Z0-9一-鿿_-]{3,24}")&&!name.matches("[-_]+");
    }
    static boolean password(String value){
        int length=value.codePointCount(0,value.length());
        return length>=10&&length<=128&&!trim(value).isEmpty()&&!value.matches("(?s).*\\p{Cs}.*");
    }
    static String invitation(String input){
        StringBuilder code=new StringBuilder();
        for(int i=0;i<input.length();i++){
            char c=input.charAt(i);
            if(!space(c)&&c!='-')code.append(c);
        }
        return code.toString().matches("[a-zA-Z0-9]{20}")?code.toString().toUpperCase(Locale.ROOT):"";
    }
    static String recovery(String input){
        StringBuilder clean=new StringBuilder();
        for(int i=0;i<input.length();i++){
            char c=input.charAt(i);
            if(!space(c)&&c!='-')clean.append(c);
        }
        String value=clean.toString();
        return value.matches("[A-Za-z0-9]{32}")?value.toUpperCase(Locale.ROOT):"";
    }
    static boolean issued(String code){
        return code!=null&&code.matches("[A-Z0-9]{4}(?:-[A-Z0-9]{4}){7}");
    }
}
