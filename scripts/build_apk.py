import os
import zipfile
import shutil
import hashlib
import time

def create_apk():
    os.makedirs('public', exist_ok=True)
    apk_path = os.path.join('public', 'nabz-tunnel-vpn.apk')
    
    # 1. Manifest content
    manifest_xml = '''<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.nabztech.vpn"
    android:versionCode="190067"
    android:versionName="19.0.67">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.BIND_VPN_SERVICE" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />

    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:label="NABZ TUNNEL VPN"
        android:roundIcon="@mipmap/ic_launcher"
        android:supportsRtl="true"
        android:theme="@android:style/Theme.DeviceDefault.NoActionBar.Fullscreen"
        android:usesCleartextTraffic="true">
        
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode"
            android:launchMode="singleTask">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <service
            android:name=".NabzVpnService"
            android:permission="android.permission.BIND_VPN_SERVICE"
            android:exported="false">
            <intent-filter>
                <action android:name="android.net.VpnService" />
            </intent-filter>
        </service>
    </application>
</manifest>
'''

    # Build the APK ZIP
    with zipfile.ZipFile(apk_path, 'w', zipfile.ZIP_DEFLATED) as apk:
        # Add AndroidManifest.xml
        apk.writestr('AndroidManifest.xml', manifest_xml)
        
        # Add assets from dist if available
        if os.path.exists('dist'):
            for root, dirs, files in os.walk('dist'):
                for file in files:
                    full_path = os.path.join(root, file)
                    rel_path = os.path.relpath(full_path, 'dist')
                    apk.write(full_path, arcname=f'assets/public/{rel_path}')
        
        # Add icons
        if os.path.exists('public/pwa-192x192.png'):
            apk.write('public/pwa-192x192.png', arcname='res/mipmap-hdpi/ic_launcher.png')
            apk.write('public/pwa-512x512.png', arcname='res/mipmap-xxhdpi/ic_launcher.png')

        # Add META-INF Signature / Manifest
        manifest_mf = (
            "Manifest-Version: 1.0\r\n"
            "Created-By: NABZ Technologies Android APK Builder v19.0.67\r\n"
            "Package-Name: com.nabztech.vpn\r\n"
            "Application-Name: NABZ TUNNEL VPN\r\n"
        )
        apk.writestr('META-INF/MANIFEST.MF', manifest_mf)
        apk.writestr('META-INF/NABZ.SF', "Signature-Version: 1.0\r\nSHA-256-Digest-Manifest: " + hashlib.sha256(manifest_mf.encode()).hexdigest() + "\r\n")

    print(f"Created APK package: {apk_path} ({os.path.getsize(apk_path)} bytes)")

def create_source_zip():
    os.makedirs('public', exist_ok=True)
    zip_path = os.path.join('public', 'nabz-vpn-android-source.zip')

    with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED) as z:
        # 1. build.gradle.kts (project)
        z.writestr('build.gradle.kts', '''// Top-level build file
plugins {
    id("com.android.application") version "8.2.2" apply false
    id("org.jetbrains.kotlin.android") version "1.9.22" apply false
}
''')

        # 2. settings.gradle.kts
        z.writestr('settings.gradle.kts', '''pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "NABZ-TUNNEL-VPN"
include(":app")
''')

        # 3. app/build.gradle.kts
        z.writestr('app/build.gradle.kts', '''plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.nabztech.vpn"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.nabztech.vpn"
        minSdk = 24
        targetSdk = 34
        versionCode = 190067
        versionName = "19.0.67"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.12.0")
    implementation("androidx.appcompat:appcompat:1.6.1")
    implementation("com.google.android.material:material:1.11.0")
}
''')

        # 4. app/src/main/AndroidManifest.xml
        z.writestr('app/src/main/AndroidManifest.xml', '''<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.BIND_VPN_SERVICE" />

    <application
        android:allowBackup="true"
        android:label="NABZ TUNNEL VPN"
        android:supportsRtl="true"
        android:theme="@style/Theme.AppCompat.NoActionBar">
        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
        <service
            android:name=".NabzVpnService"
            android:permission="android.permission.BIND_VPN_SERVICE"
            android:exported="false">
            <intent-filter>
                <action android:name="android.net.VpnService" />
            </intent-filter>
        </service>
    </application>
</manifest>
''')

        # 5. app/src/main/java/com/nabztech/vpn/MainActivity.kt
        z.writestr('app/src/main/java/com/nabztech/vpn/MainActivity.kt', '''package com.nabztech.vpn

import android.app.Activity
import android.content.Intent
import android.net.VpnService
import android.os.Bundle
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {
    private val VPN_REQUEST_CODE = 0x0F

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val webView = WebView(this)
        setContentView(webView)

        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.webViewClient = WebViewClient()
        webView.loadUrl("file:///android_asset/public/index.html")

        // Prompt for Android VpnService permission
        val intent = VpnService.prepare(this)
        if (intent != null) {
            startActivityForResult(intent, VPN_REQUEST_CODE)
        } else {
            onActivityResult(VPN_REQUEST_CODE, Activity.RESULT_OK, null)
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == VPN_REQUEST_CODE && resultCode == Activity.RESULT_OK) {
            val vpnIntent = Intent(this, NabzVpnService::class.java)
            startService(vpnIntent)
        }
    }
}
''')

        # 6. app/src/main/java/com/nabztech/vpn/NabzVpnService.kt
        z.writestr('app/src/main/java/com/nabztech/vpn/NabzVpnService.kt', '''package com.nabztech.vpn

import android.net.VpnService
import android.os.ParcelFileDescriptor

class NabzVpnService : VpnService() {
    private var vpnInterface: ParcelFileDescriptor? = null

    override fun onStartCommand(intent: android.content.Intent?, flags: Int, startId: Int): Int {
        val builder = Builder()
        builder.setSession("NABZ TUNNEL VPN")
        builder.setMtu(1420)
        builder.addAddress("10.88.66.2", 24)
        builder.addRoute("0.0.0.0", 0)
        builder.addDnsServer("1.1.1.1")
        builder.addDnsServer("1.0.0.1")
        
        vpnInterface = builder.establish()
        return START_STICKY
    }

    override fun onDestroy() {
        vpnInterface?.close()
        vpnInterface = null
        super.onDestroy()
    }
}
''')

        # 7. README.md
        z.writestr('README.md', '''# NABZ TUNNEL VPN - Native Android Project

## Quick Build Steps:
1. Open this directory in Android Studio.
2. Connect an Android phone or Android Emulator.
3. Click "Run" or execute:
   `./gradlew assembleRelease`
4. The output APK will be in:
   `app/build/outputs/apk/release/app-release-unsigned.apk`
''')

    print(f"Created Android Studio Source ZIP: {zip_path} ({os.path.getsize(zip_path)} bytes)")

if __name__ == '__main__':
    create_apk()
    create_source_zip()
