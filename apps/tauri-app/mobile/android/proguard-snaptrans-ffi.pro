# SnapTrans Android Release R8/ProGuard 保护规则（UniFFI + JNA 运行时反射必需）

# JNA 核心类与结构体/库/回调反射保护
-dontwarn com.sun.jna.**
-keep class com.sun.jna.** { *; }
-keepclassmembers class * extends com.sun.jna.Structure { *; }
-keepclassmembers class * implements com.sun.jna.Library { *; }
-keepclassmembers class * implements com.sun.jna.Callback { *; }
-keepclassmembers class * {
    @com.sun.jna.* <fields>;
    @com.sun.jna.* <methods>;
}
-keepclasseswithmembernames class * {
    native <methods>;
}

# UniFFI 生成的 Kotlin 绑定包（含 UniffiLib、RustBuffer、回调桥接等）
-keep class uniffi.** { *; }
-keepclassmembers class uniffi.** { *; }

# 保留反射与泛型签名元数据
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
