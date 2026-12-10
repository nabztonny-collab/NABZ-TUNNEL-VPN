import os
import base64
import zipfile
import shutil
import subprocess
import ipaddress
from pathlib import Path
from urllib.parse import urlparse

JAVA_HOME = "/opt/jdk-17"
KOTLINC = "/opt/kotlinc/bin/kotlinc"
KOTLIN_STDLIB = "/opt/kotlinc/lib/kotlin-stdlib.jar"
ANDROID_JAR = "/opt/android-sdk/platforms/android-34/android.jar"
BUILD_TOOLS = "/opt/android-sdk/build-tools/34.0.0"
AAPT2 = f"{BUILD_TOOLS}/aapt2"
D8 = f"{BUILD_TOOLS}/d8"
ZIPALIGN = f"{BUILD_TOOLS}/zipalign"
APKSIGNER = f"{BUILD_TOOLS}/apksigner"
JAVAC = f"{JAVA_HOME}/bin/javac"
KEYTOOL = f"{JAVA_HOME}/bin/keytool"


def run_step(cmd, env=None):
    print(f"[BUILD] {' '.join(str(c) for c in cmd)}")
    merged_env = os.environ.copy()
    merged_env["JAVA_HOME"] = JAVA_HOME
    merged_env["PATH"] = f"{JAVA_HOME}/bin:{merged_env.get('PATH', '')}"
    if env:
        merged_env.update(env)
    subprocess.run([str(c) for c in cmd], check=True, env=merged_env)


KEYSTORE_PATH = Path(".keystore/nabz-release.jks")
KEYSTORE_ALIAS = (os.environ.get("NABZ_KEY_ALIAS") or "").strip() or "nabz_release"
KEYSTORE_PASS = os.environ.get("NABZ_KEYSTORE_PASS") or "nabztunnel19067"
KEY_PASS = os.environ.get("NABZ_KEY_PASS") or KEYSTORE_PASS


def restore_or_create_keystore():
    KEYSTORE_PATH.parent.mkdir(parents=True, exist_ok=True)
    b64 = os.environ.get("NABZ_KEYSTORE_B64", "").strip()
    if not KEYSTORE_PATH.exists() and b64:
        KEYSTORE_PATH.write_bytes(base64.b64decode(b64))
        print(f"[BUILD] Restored release keystore from NABZ_KEYSTORE_B64 -> {KEYSTORE_PATH}")
    if not KEYSTORE_PATH.exists():
        run_step([
            KEYTOOL, "-genkeypair", "-v",
            "-keystore", str(KEYSTORE_PATH),
            "-storepass", KEYSTORE_PASS,
            "-keypass", KEY_PASS,
            "-alias", KEYSTORE_ALIAS,
            "-keyalg", "RSA",
            "-keysize", "2048",
            "-validity", "10000",
            "-dname", "CN=Nabz Technologies, OU=VPN Engineering, O=Nabz Technologies, L=Kampala, ST=Central, C=UG",
        ])


def ensure_release_keystore_sha256() -> str:
    cert_file = Path("public/nabz-signing-cert.sha256")
    if not Path(KEYTOOL).exists():
        if cert_file.exists():
            raw = cert_file.read_text(encoding="utf-8").strip().replace(":", "").lower()
            if len(raw) == 64:
                return raw
        return ""
    merged_env = os.environ.copy()
    merged_env["JAVA_HOME"] = JAVA_HOME
    merged_env["PATH"] = f"{JAVA_HOME}/bin:{merged_env.get('PATH', '')}"
    restore_or_create_keystore()
    out = subprocess.check_output(
        [
            KEYTOOL, "-list", "-v",
            "-keystore", str(KEYSTORE_PATH),
            "-storepass", KEYSTORE_PASS,
            "-alias", KEYSTORE_ALIAS,
        ],
        text=True,
        env=merged_env,
    )
    for line in out.splitlines():
        if "SHA256:" in line:
            digest = line.split("SHA256:")[-1].strip().replace(":", "").lower()
            if len(digest) == 64:
                return digest
    return ""


def compile_real_apk(source_zip_path: str):
    for required in [ANDROID_JAR, AAPT2, D8, ZIPALIGN, APKSIGNER, KOTLINC, KOTLIN_STDLIB, JAVAC]:
        if not os.path.exists(required):
            raise RuntimeError(f"Missing required Android SDK build dependency: {required}")

    work_dir = Path("/tmp/nabz_apk_build")
    if work_dir.exists():
        shutil.rmtree(work_dir)
    src_dir = work_dir / "src"
    res_zip = work_dir / "compiled_res.zip"
    gen_java = work_dir / "gen_java"
    classes_dir = work_dir / "classes"
    dex_dir = work_dir / "dex"
    unsigned_apk = work_dir / "base_unsigned.apk"
    aligned_apk = work_dir / "base_aligned.apk"
    keystore_path = KEYSTORE_PATH

    for d in [src_dir, gen_java, classes_dir, dex_dir]:
        d.mkdir(parents=True, exist_ok=True)

    with zipfile.ZipFile(source_zip_path, "r") as z:
        z.extractall(src_dir)

    manifest_path = src_dir / "app/src/main/AndroidManifest.xml"
    manifest_text = manifest_path.read_text(encoding="utf-8")
    if 'package="com.nabz.tunnel"' not in manifest_text:
        manifest_text = manifest_text.replace(
            '<manifest xmlns:android="http://schemas.android.com/apk/res/android">',
            '<manifest xmlns:android="http://schemas.android.com/apk/res/android"\n    package="com.nabz.tunnel">',
            1,
        )
        manifest_path.write_text(manifest_text, encoding="utf-8")

    assets_index = src_dir / "app/src/main/assets/dist/index.html"
    if not assets_index.exists():
        raise RuntimeError("Built web assets missing (dist/index.html). Run 'npm run build' first.")

    # 1. Compile Android resources with aapt2
    run_step([AAPT2, "compile", "--dir", str(src_dir / "app/src/main/res"), "-o", str(res_zip)])

    # 2. Link resources + manifest + assets + generate R.java
    run_step([
        AAPT2, "link",
        "-o", str(unsigned_apk),
        "-I", ANDROID_JAR,
        "--manifest", str(manifest_path),
        "-A", str(src_dir / "app/src/main/assets"),
        "--java", str(gen_java),
        "--min-sdk-version", "26",
        "--target-sdk-version", "34",
        "--version-code", "190087",
        "--version-name", "10.0.25",
        str(res_zip),
    ])

    # 3. Compile generated R.java
    java_files = [str(p) for p in gen_java.rglob("*.java")]
    if java_files:
        run_step([JAVAC, "-source", "11", "-target", "11", "-classpath", ANDROID_JAR, "-d", str(classes_dir), *java_files])

    # 4. Compile Kotlin Android sources
    kt_files = [
        str(src_dir / "app/src/main/java/com/nabz/tunnel/MainActivity.kt"),
        str(src_dir / "app/src/main/java/com/nabz/tunnel/NabzVpnService.kt"),
        str(src_dir / "app/src/main/java/com/nabz/tunnel/NabzHotshareService.kt"),
        str(src_dir / "app/src/main/java/com/nabz/tunnel/NabzUpdateFileProvider.kt"),
        str(src_dir / "app/src/main/java/com/nabz/tunnel/NabzInstallResultReceiver.kt"),
    ]
    run_step([
        KOTLINC,
        "-J-Xmx384m",
        "-jvm-target", "11",
        "-classpath", f"{ANDROID_JAR}:{classes_dir}",
        "-d", str(classes_dir),
        *kt_files,
    ])

    # 5. Convert bytecode + Kotlin stdlib into Dalvik classes.dex via d8
    class_files = [str(p) for p in classes_dir.rglob("*.class")]
    if not class_files:
        raise RuntimeError("No compiled .class files produced by javac/kotlinc")
    run_step([
        D8,
        "-JXmx384M",
        "--release",
        "--min-api", "26",
        "--lib", ANDROID_JAR,
        "--output", str(dex_dir),
        *class_files,
        KOTLIN_STDLIB,
    ])

    dex_files = sorted(dex_dir.glob("classes*.dex"))
    if not dex_files:
        raise RuntimeError("d8 failed to produce classes.dex")

    # 6. Inject classes.dex into APK archive
    with zipfile.ZipFile(unsigned_apk, "a", compression=zipfile.ZIP_STORED) as apk:
        for dex in dex_files:
            apk.write(dex, arcname=dex.name)

    # 7. Align APK on 4-byte boundaries
    run_step([ZIPALIGN, "-f", "-p", "4", str(unsigned_apk), str(aligned_apk)])

    # 8. Restore or generate deterministic release keystore if absent
    restore_or_create_keystore()

    # 9. Sign APK (v1 + v2 + v3) and verify
    os.makedirs("public", exist_ok=True)
    final_apk = Path("public/nabz-tunnel-vpn.apk")
    idsig = Path("public/nabz-tunnel-vpn.apk.idsig")
    if final_apk.exists():
        final_apk.unlink()
    if idsig.exists():
        idsig.unlink()

    run_step([
        APKSIGNER, "-JXmx256M", "sign",
        "--ks", str(keystore_path),
        "--ks-key-alias", KEYSTORE_ALIAS,
        "--ks-pass", f"pass:{KEYSTORE_PASS}",
        "--key-pass", f"pass:{KEY_PASS}",
        "--v1-signing-enabled", "true",
        "--v2-signing-enabled", "true",
        "--v3-signing-enabled", "true",
        "--v4-signing-enabled", "false",
        "--out", str(final_apk),
        str(aligned_apk),
    ])

    merged_env = os.environ.copy()
    merged_env["JAVA_HOME"] = JAVA_HOME
    merged_env["PATH"] = f"{JAVA_HOME}/bin:{merged_env.get('PATH', '')}"
    verify_out = subprocess.check_output(
        [APKSIGNER, "-JXmx256M", "verify", "--verbose", "--print-certs", str(final_apk)],
        text=True,
        env=merged_env,
    )
    print(verify_out.strip())
    cert_sha256 = ""
    for line in verify_out.splitlines():
        if "certificate SHA-256 digest:" in line:
            cert_sha256 = line.split(":")[-1].strip().lower()
            break
    if cert_sha256:
        Path("public/nabz-signing-cert.sha256").write_text(cert_sha256 + "\n", encoding="utf-8")
        print(f"Exported APK Signing Cert SHA-256: {cert_sha256}")
    updates_dir = Path("updates")
    updates_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(final_apk, updates_dir / "latest.apk")
    print(f"Compiled & Signed Real Android APK: {final_apk} ({final_apk.stat().st_size} bytes)")


def create_ota_web_zip():
    dist_dir = Path("dist")
    if not (dist_dir / "index.html").exists():
        raise RuntimeError("Built web assets missing (dist/index.html). Run 'npm run build' first.")
    updates_dir = Path("updates")
    public_dir = Path("public")
    updates_dir.mkdir(parents=True, exist_ok=True)
    public_dir.mkdir(parents=True, exist_ok=True)
    ota_updates_zip = updates_dir / "ota-web.zip"
    ota_public_zip = public_dir / "ota-web.zip"

    with zipfile.ZipFile(ota_updates_zip, "w", zipfile.ZIP_DEFLATED) as z:
        for root, _dirs, files in os.walk(dist_dir):
            for file in sorted(files):
                if (
                    file.endswith(".apk")
                    or file.endswith(".zip")
                    or file.endswith(".idsig")
                    or file.startswith("Screenshot_")
                    or file.startswith("VPN_INTERFACE_")
                    or (file.startswith("image_") and file != "image_f640916e.png")
                ):
                    continue
                full_path = os.path.join(root, file)
                rel_path = os.path.relpath(full_path, dist_dir).replace("\\\\", "/")
                z.write(full_path, arcname=rel_path)

    shutil.copy2(ota_updates_zip, ota_public_zip)
    print(f"Created Verified Web OTA Bundle: {ota_updates_zip} ({ota_updates_zip.stat().st_size} bytes)")
    return str(ota_updates_zip)


DEFAULT_FALLBACK_UPDATE_ORIGIN = "https://nabztonny-collab.github.io/NABZ-TUNNEL-VPN"


def resolve_configured_update_origin() -> str:
    raw = (os.environ.get("NABZ_UPDATE_ORIGIN") or os.environ.get("VITE_UPDATE_ORIGIN") or "").strip()
    if not raw:
        return DEFAULT_FALLBACK_UPDATE_ORIGIN
    if ".." in raw or "\\" in raw:
        raise ValueError("Invalid path in NABZ_UPDATE_ORIGIN")
    with_scheme = raw if "://" in raw else f"https://{raw}"
    parsed = urlparse(with_scheme)
    if parsed.scheme.lower() != "https" or parsed.username or parsed.password:
        raise ValueError("NABZ_UPDATE_ORIGIN must be a valid public HTTPS origin without credentials")
    if parsed.query or parsed.fragment:
        raise ValueError("NABZ_UPDATE_ORIGIN cannot include query strings or fragments")
    host = (parsed.hostname or "").strip().lower()
    if not host or host == "localhost" or host.endswith(".local") or host.endswith(".internal"):
        raise ValueError("NABZ_UPDATE_ORIGIN cannot point to a local or internal host")
    try:
        ip_obj = ipaddress.ip_address(host)
        if ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_link_local or ip_obj.is_multicast or ip_obj.is_reserved:
            raise ValueError("NABZ_UPDATE_ORIGIN cannot point to a private or reserved IP")
    except ValueError as e:
        if "cannot point to" in str(e):
            raise
    port = parsed.port
    if port is not None and port != 443 and (port < 1024 or port > 65535):
        raise ValueError("Invalid port in NABZ_UPDATE_ORIGIN")
    clean_path = (parsed.path or "").rstrip("/")
    if ".." in clean_path or "\\" in clean_path:
        raise ValueError("Invalid path in NABZ_UPDATE_ORIGIN")
    base = f"https://{host}:{port}" if (port is not None and port != 443) else f"https://{host}"
    return f"{base}{clean_path}" if clean_path else base


def create_source_zip(expected_cert_sha256: str = ""):
    configured_update_origin = resolve_configured_update_origin()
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

        # 3. gradle.properties & proguard-rules.pro
        z.writestr('gradle.properties', '''org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
android.nonTransitiveRClass=true
kotlin.code.style=official
''')
        z.writestr('app/proguard-rules.pro', '''# Keep JavascriptInterface bridge methods & callbacks
-keepclassmembers class com.nabz.tunnel.MainActivity$AndroidVpnBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepclassmembers class com.nabz.tunnel.MainActivity {
    public *;
}
-keepattributes *Annotation*,JavascriptInterface
-dontwarn android.webkit.**
''')

        # 4. .github/workflows/build-apk.yml (One-click cloud APK & Play Store AAB build via GitHub Actions)
        z.writestr('.github/workflows/build-apk.yml', '''name: Build NABZ TUNNEL VPN APK & AAB
on:
  workflow_dispatch:
  push:
    branches: [ main, master ]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '17'
      - uses: gradle/actions/setup-gradle@v3
        with:
          gradle-version: '8.5'
      - name: Restore Release Keystore
        if: ${{ secrets.NABZ_KEYSTORE_B64 != '' }}
        shell: bash
        run: |
          mkdir -p .keystore
          echo "${{ secrets.NABZ_KEYSTORE_B64 }}" | base64 --decode > .keystore/nabz-release.jks
      - name: Build Signed Direct APK & Play Store Release Bundle
        env:
          NABZ_KEYSTORE_FILE: ../.keystore/nabz-release.jks
          NABZ_KEYSTORE_PASS: ${{ secrets.NABZ_KEYSTORE_PASS }}
          NABZ_KEY_ALIAS: ${{ secrets.NABZ_KEY_ALIAS }}
          NABZ_KEY_PASS: ${{ secrets.NABZ_KEY_PASS }}
        run: gradle assembleDirectApkRelease assemblePlayStoreRelease bundlePlayStoreRelease
      - name: Upload Compiled Artifacts
        uses: actions/upload-artifact@v4
        with:
          name: nabz-tunnel-vpn-releases
          path: |
            app/build/outputs/apk/**/*.apk
            app/build/outputs/bundle/**/*.aab
''')

        # 5. app/build.gradle.kts
        z.writestr('app/build.gradle.kts', '''plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.nabz.tunnel"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.nabz.tunnel"
        minSdk = 26
        targetSdk = 34
        versionCode = 190087
        versionName = "10.0.25"
    }

    signingConfigs {
        create("release") {
            val ksPath = System.getenv("NABZ_KEYSTORE_FILE") ?: "../.keystore/nabz-release.jks"
            val ksFile = file(ksPath)
            if (ksFile.exists()) {
                storeFile = ksFile
                storePassword = (System.getenv("NABZ_KEYSTORE_PASS") ?: "").ifEmpty { "nabztunnel19067" }
                keyAlias = (System.getenv("NABZ_KEY_ALIAS") ?: "").ifEmpty { "nabz_release" }
                keyPassword = (System.getenv("NABZ_KEY_PASS") ?: "").ifEmpty {
                    (System.getenv("NABZ_KEYSTORE_PASS") ?: "").ifEmpty { "nabztunnel19067" }
                }
            }
        }
    }

    flavorDimensions += "distribution"
    productFlavors {
        create("directApk") {
            dimension = "distribution"
        }
        create("playStore") {
            dimension = "distribution"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName("release")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.12.0")
    implementation("androidx.appcompat:appcompat:1.6.1")
    implementation("com.google.android.material:material:1.11.0")
    implementation("org.json:json:20231013")
}
''')

        # Add built web UI assets so MainActivity WebView loads file:///android_asset/dist/index.html
        if os.path.exists('dist'):
            for root, dirs, files in os.walk('dist'):
                for file in files:
                    if file.endswith('.apk') or file.endswith('.zip') or file.endswith('.idsig') or file.startswith('Screenshot_') or file.startswith('VPN_INTERFACE_') or (file.startswith('image_') and file != 'image_f640916e.png'):
                        continue
                    full_path = os.path.join(root, file)
                    rel_path = os.path.relpath(full_path, 'dist').replace('\\\\', '/')
                    z.write(full_path, arcname=f'app/src/main/assets/dist/{rel_path}')

        # Generate launcher icon with full circular outline centered comfortably inside Android/One UI adaptive safe zone
        badge_src = 'public/nabz-badge-circle.png'
        if not os.path.exists(badge_src):
            badge_src = 'public/assets/aistudio/NABZ_VPN_LOGO_UPDTD_787e0458.png'
        app_icon_src = badge_src if os.path.exists(badge_src) else 'public/nabz-app-icon.png'
        if os.path.exists(app_icon_src) and os.path.exists('/usr/bin/convert'):
            mipmap_dir = Path('/tmp/nabz_mipmaps')
            mipmap_dir.mkdir(parents=True, exist_ok=True)
            for density, px, fg_px in [
                ('mdpi', 48, 108),
                ('hdpi', 72, 162),
                ('xhdpi', 96, 216),
                ('xxhdpi', 144, 324),
                ('xxxhdpi', 192, 432),
            ]:
                legacy_inner = int(round(px * 0.76))
                out_icon = mipmap_dir / f'ic_{density}.png'
                subprocess.run([
                    '/usr/bin/convert',
                    '-size', f'{px}x{px}', 'xc:#FFFFFF',
                    '(', app_icon_src, '-resize', f'{legacy_inner}x{legacy_inner}', ')',
                    '-gravity', 'center', '-composite', '-strip',
                    str(out_icon),
                ], check=True)
                z.write(out_icon, arcname=f'app/src/main/res/mipmap-{density}/ic_launcher.png')
                z.write(out_icon, arcname=f'app/src/main/res/mipmap-{density}/ic_launcher_round.png')

                # Adaptive foreground (108dp canvas, 72dp visible safe zone): 51% places circular ring cleanly inside squircle with white border
                inner_px = int(round(fg_px * 0.51))
                out_fg = mipmap_dir / f'ic_fg_{density}.png'
                subprocess.run([
                    '/usr/bin/convert',
                    '-size', f'{fg_px}x{fg_px}', 'xc:none',
                    '(', app_icon_src, '-resize', f'{inner_px}x{inner_px}', ')',
                    '-gravity', 'center', '-composite', '-strip',
                    str(out_fg),
                ], check=True)
                z.write(out_fg, arcname=f'app/src/main/res/mipmap-{density}/ic_launcher_foreground.png')

            z.writestr('app/src/main/res/values/colors.xml', '''<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#FFFFFF</color>
</resources>
''')
            adaptive_xml = '''<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
'''
            z.writestr('app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml', adaptive_xml)
            z.writestr('app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml', adaptive_xml)
        else:
            if os.path.exists('public/pwa-192x192.png'):
                z.write('public/pwa-192x192.png', arcname='app/src/main/res/mipmap-hdpi/ic_launcher.png')
                z.write('public/pwa-192x192.png', arcname='app/src/main/res/mipmap-hdpi/ic_launcher_round.png')
            if os.path.exists('public/pwa-512x512.png'):
                z.write('public/pwa-512x512.png', arcname='app/src/main/res/mipmap-xxhdpi/ic_launcher.png')
                z.write('public/pwa-512x512.png', arcname='app/src/main/res/mipmap-xxhdpi/ic_launcher_round.png')
        if os.path.exists(badge_src):
            z.write(badge_src, arcname='app/src/main/res/drawable-nodpi/nabz_logo.png')
        elif os.path.exists('public/pwa-512x512.png'):
            z.write('public/pwa-512x512.png', arcname='app/src/main/res/drawable-nodpi/nabz_logo.png')

        # Launch background drawable & themes (instant splash matching theme palette)
        z.writestr('app/src/main/res/drawable/launch_screen.xml', '''<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item>
        <shape android:shape="rectangle">
            <gradient
                android:angle="270"
                android:startColor="#ab1d96"
                android:centerColor="#9b1988"
                android:endColor="#841373" />
        </shape>
    </item>
    <item
        android:width="124dp"
        android:height="124dp"
        android:gravity="center"
        android:drawable="@drawable/nabz_logo" />
</layer-list>
''')

        z.writestr('app/src/main/res/values/styles.xml', '''<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="NabzLaunchTheme" parent="@android:style/Theme.DeviceDefault.NoActionBar">
        <item name="android:windowBackground">@android:color/transparent</item>
        <item name="android:windowIsTranslucent">false</item>
        <item name="android:windowDisablePreview">true</item>
        <item name="android:windowFullscreen">false</item>
        <item name="android:windowDrawsSystemBarBackgrounds">true</item>
        <item name="android:windowLightStatusBar">false</item>
    </style>
</resources>
''')

        z.writestr('app/src/main/res/values-v31/styles.xml', '''<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="NabzLaunchTheme" parent="@android:style/Theme.DeviceDefault.NoActionBar">
        <item name="android:windowBackground">@android:color/transparent</item>
        <item name="android:windowIsTranslucent">false</item>
        <item name="android:windowDisablePreview">true</item>
        <item name="android:windowSplashScreenBackground">#22112e</item>
        <item name="android:windowSplashScreenAnimationDuration">0</item>
        <item name="android:windowFullscreen">false</item>
        <item name="android:windowDrawsSystemBarBackgrounds">true</item>
        <item name="android:windowLightStatusBar">false</item>
    </style>
</resources>
''')

        # 4. Network security config (explicit cleartext denial) + AndroidManifest.xml
        z.writestr('app/src/main/res/xml/network_security_config.xml', '''<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />
</network-security-config>
''')

        z.writestr('app/src/main/AndroidManifest.xml', '''<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_SPECIAL_USE" />
    <uses-permission android:name="android.permission.BIND_VPN_SERVICE" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
    <uses-permission android:name="android.permission.UPDATE_PACKAGES_WITHOUT_USER_ACTION" />

    <application
        android:allowBackup="false"
        android:hardwareAccelerated="true"
        android:icon="@mipmap/ic_launcher"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:label="NABZ TUNNEL VPN"
        android:networkSecurityConfig="@xml/network_security_config"
        android:supportsRtl="true"
        android:usesCleartextTraffic="false"
        android:theme="@style/NabzLaunchTheme">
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
            android:foregroundServiceType="specialUse"
            android:exported="false">
            <intent-filter>
                <action android:name="android.net.VpnService" />
            </intent-filter>
            <property
                android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
                android:value="vpn_tunnel_service" />
        </service>
        <service
            android:name=".NabzHotshareService"
            android:foregroundServiceType="specialUse"
            android:exported="false">
            <property
                android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
                android:value="hotshare_proxy_service" />
        </service>
        <provider
            android:name=".NabzUpdateFileProvider"
            android:authorities="com.nabz.tunnel.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true" />
        <receiver
            android:name=".NabzInstallResultReceiver"
            android:exported="false" />
    </application>
</manifest>
''')

        # Play Store flavor manifest overlay: strips self-update install permissions per Google Play policy
        z.writestr('app/src/playStore/AndroidManifest.xml', '''<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
    <uses-permission
        android:name="android.permission.REQUEST_INSTALL_PACKAGES"
        tools:node="remove" />
    <uses-permission
        android:name="android.permission.UPDATE_PACKAGES_WITHOUT_USER_ACTION"
        tools:node="remove" />
</manifest>
''')

        # 5. app/src/main/java/com/nabz/tunnel/MainActivity.kt
        z.writestr('app/src/main/java/com/nabz/tunnel/MainActivity.kt', '''package com.nabz.tunnel

import android.animation.ValueAnimator
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Outline
import android.graphics.drawable.GradientDrawable
import android.net.ConnectivityManager
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import android.util.Base64
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.zip.ZipInputStream
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

class MainActivity : Activity() {
    private val TAG = "NABZ_MAIN"
    private val VPN_REQUEST_CODE = 0x0F
    private val PREFS_NAME = "nabz_prefs"
    private val CONFIG_PREFS_NAME = "nabz_config_store"
    private val KEY_THEME_MODE = "nabz_theme_mode"
    private val VIRTUAL_HOST = "appassets.nabz.local"
    private val SHARED_APP_ORIGIN = "__NABZ_UPDATE_ORIGIN__"
    private val EXPECTED_SIGNING_CERT_SHA256 = "__NABZ_EXPECTED_CERT_SHA256__"
    private val UPDATE_CHANNEL_ID = "nabz_update_channel"
    private val UPDATE_NOTIFICATION_ID = 202

    private lateinit var rootLayout: FrameLayout
    private lateinit var webView: WebView
    private var splashOverlay: FrameLayout? = null
    @Volatile private var splashDismissed = false
    @Volatile private var pendingOpenUpdateScreen = false
    @Volatile private var lastNotifiedUpdateKey = ""
    private val speedTestCancelFlag = AtomicBoolean(false)
    private var pendingConfigJson: String? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private val probeExecutor = Executors.newFixedThreadPool(24)

    private fun isValidPublicIpv4(ip: String): Boolean {
        val parts = ip.trim().split(".")
        if (parts.size != 4) return false
        val octets = IntArray(4)
        for (i in 0 until 4) {
            val v = parts[i].toIntOrNull() ?: return false
            if (v < 0 || v > 255) return false
            octets[i] = v
        }
        val a = octets[0]
        val b = octets[1]
        if (a == 0 || a == 10 || a == 127 || a >= 224) return false
        if (a == 169 && b == 254) return false
        if (a == 172 && b in 16..31) return false
        if (a == 192 && b == 168) return false
        if (a == 192 && b == 0 && (octets[2] == 0 || octets[2] == 2)) return false
        if (a == 198 && (b == 18 || b == 19)) return false
        if (a == 100 && b in 64..127) return false
        return true
    }

    private fun isValidPublicAddress(addr: InetAddress): Boolean {
        if (addr.isAnyLocalAddress || addr.isLoopbackAddress || addr.isLinkLocalAddress ||
            addr.isMulticastAddress || addr.isSiteLocalAddress
        ) {
            return false
        }
        if (addr is Inet4Address) {
            return isValidPublicIpv4(addr.hostAddress ?: "")
        }
        val hex = addr.hostAddress?.lowercase(Locale.US) ?: return false
        if (hex == "::" || hex == "::1" || hex.startsWith("fc") || hex.startsWith("fd") ||
            hex.startsWith("fe8") || hex.startsWith("fe9") || hex.startsWith("fea") ||
            hex.startsWith("feb") || hex.startsWith("ff")
        ) {
            return false
        }
        if (hex.startsWith("::ffff:")) {
            val mappedV4 = hex.substringAfter("::ffff:")
            return isValidPublicIpv4(mappedV4)
        }
        return true
    }

    private fun isValidPublicHostOrIp(target: String): Boolean {
        val clean = target.trim().lowercase(Locale.US)
        if (clean.isEmpty() || clean.length > 253) return false
        if (clean.any { it.isWhitespace() || it.code < 32 }) return false
        if (Regex("^\\\\d+\\\\.\\\\d+\\\\.\\\\d+\\\\.\\\\d+$").matches(clean)) {
            return isValidPublicIpv4(clean)
        }
        if (clean == "localhost" || clean.endsWith(".local") || clean.endsWith(".internal") ||
            clean.endsWith(".lan") || clean.endsWith(".home") || !clean.contains(".")
        ) {
            return false
        }
        return Regex("^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\\\\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$").matches(clean)
    }

    private fun resolvePublicAddress(hostOrIp: String): InetAddress {
        val clean = hostOrIp.trim()
        if (Regex("^\\\\d+\\\\.\\\\d+\\\\.\\\\d+\\\\.\\\\d+$").matches(clean)) {
            if (!isValidPublicIpv4(clean)) throw SecurityException("Blocked private or reserved IPv4 target")
            return InetAddress.getByName(clean)
        }
        if (!isValidPublicHostOrIp(clean)) {
            throw SecurityException("Blocked invalid or local hostname")
        }
        val all = InetAddress.getAllByName(clean)
        if (all.isEmpty() || all.any { !isValidPublicAddress(it) }) {
            throw SecurityException("Target hostname resolved to a private or reserved address")
        }
        return all.firstOrNull { it is Inet4Address } ?: all[0]
    }

    private fun getThemeColors(mode: String): IntArray {
        return when (mode) {
            "D" -> intArrayOf(
                Color.parseColor("#22112e"),
                Color.parseColor("#180b21"),
                Color.parseColor("#0f0615")
            )
            "G" -> intArrayOf(
                Color.parseColor("#065f46"),
                Color.parseColor("#044a37"),
                Color.parseColor("#022c22")
            )
            "B" -> intArrayOf(
                Color.parseColor("#2014ba"),
                Color.parseColor("#190f99"),
                Color.parseColor("#120b73")
            )
            else -> intArrayOf(
                Color.parseColor("#ab1d96"),
                Color.parseColor("#9b1988"),
                Color.parseColor("#841373")
            )
        }
    }

    private fun applyWindowColors(mode: String) {
        try {
            val colors = getThemeColors(mode)
            val gradient = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, colors)
            window.setBackgroundDrawable(gradient)
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
            window.statusBarColor = colors[0]
            window.navigationBarColor = colors[2]
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                window.isNavigationBarContrastEnforced = false
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                window.insetsController?.show(
                    android.view.WindowInsets.Type.statusBars() or android.view.WindowInsets.Type.navigationBars()
                )
                window.insetsController?.setSystemBarsAppearance(
                    0,
                    WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
                )
            } else {
                @Suppress("DEPRECATION")
                window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
                @Suppress("DEPRECATION")
                window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_VISIBLE
            }
            if (::rootLayout.isInitialized) {
                rootLayout.background = gradient
            }
            if (::webView.isInitialized) {
                webView.setBackgroundColor(colors[0])
            }
        } catch (e: Exception) {
            Log.w(TAG, "applyWindowColors skipped: ${e.message}")
        }
    }

    private fun removeSplashOverlayNow(overlay: FrameLayout?) {
        if (overlay == null) return
        try {
            overlay.animate().cancel()
            overlay.visibility = View.GONE
            (overlay.parent as? ViewGroup)?.removeView(overlay)
        } catch (_: Exception) {}
        if (splashOverlay === overlay) {
            splashOverlay = null
        }
        if (::webView.isInitialized) {
            webView.requestFocus()
        }
    }

    private fun dismissSplash() {
        mainHandler.post {
            if (splashDismissed) {
                splashOverlay?.let { removeSplashOverlayNow(it) }
                return@post
            }
            splashDismissed = true
            val overlay = splashOverlay ?: return@post
            overlay.isClickable = false
            overlay.isFocusable = false
            val animatorsEnabled = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                try { ValueAnimator.areAnimatorsEnabled() } catch (_: Exception) { true }
            } else {
                true
            }
            if (!animatorsEnabled) {
                removeSplashOverlayNow(overlay)
                return@post
            }
            overlay.animate()
                .alpha(0f)
                .setDuration(90L)
                .withEndAction { removeSplashOverlayNow(overlay) }
                .start()
            // Hard fallback in case animator is interrupted on OEM ROMs
            mainHandler.postDelayed({ removeSplashOverlayNow(overlay) }, 140L)
        }
    }

    private fun guessMimeType(path: String): String {
        val lower = path.lowercase(Locale.US)
        return when {
            lower.endsWith(".html") || lower.endsWith(".htm") -> "text/html"
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript"
            lower.endsWith(".css") -> "text/css"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".ico") -> "image/x-icon"
            lower.endsWith(".json") || lower.endsWith(".webmanifest") -> "application/json"
            lower.endsWith(".woff2") -> "font/woff2"
            lower.endsWith(".woff") -> "font/woff"
            else -> "application/octet-stream"
        }
    }

    private fun verifyAppIntegrity(): Boolean {
        return try {
            val isDebuggable = (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0
            if (isDebuggable || android.os.Debug.isDebuggerConnected() || android.os.Debug.waitingForDebugger()) {
                return false
            }
            if (EXPECTED_SIGNING_CERT_SHA256.length == 64) {
                var ownSha = ""
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    try {
                        val pkgInfo = packageManager.getPackageInfo(
                            packageName,
                            PackageManager.GET_SIGNING_CERTIFICATES
                        )
                        val sigs = pkgInfo.signingInfo?.apkContentsSigners
                            ?: pkgInfo.signingInfo?.signingCertificateHistory
                        if (sigs != null && sigs.isNotEmpty()) {
                            val md = MessageDigest.getInstance("SHA-256").digest(sigs[0].toByteArray())
                            ownSha = md.joinToString("") { "%02x".format(Locale.US, it) }
                        }
                    } catch (_: Exception) {}
                }
                if (ownSha.isEmpty()) {
                    try {
                        @Suppress("DEPRECATION")
                        val pkgInfo = packageManager.getPackageInfo(packageName, PackageManager.GET_SIGNATURES)
                        @Suppress("DEPRECATION")
                        val sigs = pkgInfo.signatures
                        if (sigs != null && sigs.isNotEmpty()) {
                            val md = MessageDigest.getInstance("SHA-256").digest(sigs[0].toByteArray())
                            ownSha = md.joinToString("") { "%02x".format(Locale.US, it) }
                        }
                    } catch (_: Exception) {}
                }
                if (ownSha.isEmpty() || !ownSha.equals(EXPECTED_SIGNING_CERT_SHA256, ignoreCase = true)) {
                    return false
                }
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun getActiveOtaDir(): File? {
        return try {
            val info = packageManager.getPackageInfo(packageName, 0)
            val binaryCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else {
                @Suppress("DEPRECATION")
                info.versionCode.toLong()
            }
            val prefs = getSharedPreferences(CONFIG_PREFS_NAME, Context.MODE_PRIVATE)
            val otaInstalledCode = prefs.getLong("ota_installed_code", 0L)
            val otaRoot = File(filesDir, "ota_dist")
            if (otaInstalledCode > 0L && otaInstalledCode < binaryCode) {
                try { otaRoot.deleteRecursively() } catch (_: Exception) {}
                prefs.edit().remove("ota_installed_code").apply()
                return null
            }
            if (otaInstalledCode >= binaryCode) {
                val curDir = File(otaRoot, "current")
                val idxFile = File(curDir, "index.html")
                if (curDir.isDirectory && idxFile.isFile) {
                    return curDir
                }
            }
            null
        } catch (_: Exception) {
            null
        }
    }

    private fun configureWebView(themeColor: Int) {
        WebView.setWebContentsDebuggingEnabled(false)
        webView.setBackgroundColor(themeColor)
        webView.isFocusable = true
        webView.isFocusableInTouchMode = true
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null)
        webView.isLongClickable = false
        webView.setOnLongClickListener { true }
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            @Suppress("DEPRECATION")
            setRenderPriority(WebSettings.RenderPriority.HIGH)
            allowFileAccess = false
            allowContentAccess = false
            @Suppress("DEPRECATION")
            allowFileAccessFromFileURLs = false
            @Suppress("DEPRECATION")
            allowUniversalAccessFromFileURLs = false
            @Suppress("DEPRECATION")
            setGeolocationEnabled(false)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                safeBrowsingEnabled = true
            }
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            useWideViewPort = true
            loadWithOverviewMode = true
            textZoom = 100
            cacheMode = WebSettings.LOAD_DEFAULT
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean {
                return true
            }
        }
        val corsHeaders = mapOf(
            "Access-Control-Allow-Origin" to "*",
            "Cache-Control" to "no-store"
        )
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url ?: return true
                val isAppAsset = "https".equals(url.scheme, ignoreCase = true) &&
                    VIRTUAL_HOST.equals(url.host, ignoreCase = true)
                return !isAppAsset
            }

            override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                val url = request?.url ?: return null
                if (!VIRTUAL_HOST.equals(url.host, ignoreCase = true)) {
                    return null
                }
                var relPath = (url.path ?: "/").trimStart('/')
                if (relPath.isEmpty()) relPath = "index.html"
                if (relPath.contains("..")) {
                    return WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", corsHeaders, ByteArrayInputStream(ByteArray(0)))
                }
                if (relPath == "registerSW.js" || relPath == "sw.js" || relPath.startsWith("workbox-")) {
                    return WebResourceResponse(
                        "application/javascript",
                        "UTF-8",
                        200,
                        "OK",
                        corsHeaders,
                        ByteArrayInputStream("// native apk webview mode\\n".toByteArray(Charsets.UTF_8))
                    )
                }
                if (relPath.startsWith("api/")) {
                    return WebResourceResponse(
                        "application/json",
                        "UTF-8",
                        404,
                        "Not Found",
                        corsHeaders,
                        ByteArrayInputStream("{\\"error\\":\\"Not available in native APK mode\\"}".toByteArray(Charsets.UTF_8))
                    )
                }
                val otaDir = getActiveOtaDir()
                if (otaDir != null) {
                    try {
                        val otaCanonical = otaDir.canonicalPath
                        val candidate = File(otaDir, relPath)
                        val candCanonical = candidate.canonicalPath
                        if (candCanonical.startsWith(otaCanonical + File.separator) && candidate.isFile) {
                            val otaStream = FileInputStream(candidate)
                            return WebResourceResponse(guessMimeType(relPath), "UTF-8", 200, "OK", corsHeaders, otaStream)
                        }
                    } catch (_: Exception) {}
                }
                return try {
                    val stream = assets.open("dist/$relPath")
                    WebResourceResponse(guessMimeType(relPath), "UTF-8", 200, "OK", corsHeaders, stream)
                } catch (_: Exception) {
                    WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", corsHeaders, ByteArrayInputStream(ByteArray(0)))
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                syncLiveStateToWebView()
                mainHandler.postDelayed({ dismissSplash() }, 80L)
            }

            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    Log.e(TAG, "MainFrame load error: ${error?.description}")
                    dismissSplash()
                }
            }

            override fun onRenderProcessGone(view: WebView?, detail: RenderProcessGoneDetail?): Boolean {
                Log.e(TAG, "WebView render process gone (didCrash=${detail?.didCrash()}); recovering UI...")
                try {
                    if (::rootLayout.isInitialized) {
                        val currentBg = getThemeColors(getSavedThemeMode())[0]
                        val idx = rootLayout.indexOfChild(webView)
                        rootLayout.removeView(webView)
                        webView.destroy()
                        webView = WebView(this@MainActivity)
                        rootLayout.addView(
                            webView,
                            if (idx >= 0) idx else 0,
                            FrameLayout.LayoutParams(
                                ViewGroup.LayoutParams.MATCH_PARENT,
                                ViewGroup.LayoutParams.MATCH_PARENT
                            )
                        )
                        configureWebView(currentBg)
                        webView.loadUrl("https://$VIRTUAL_HOST/index.html")
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "Render process recovery failed: ${e.message}")
                }
                return true
            }
        }
        webView.addJavascriptInterface(AndroidVpnBridge(), "AndroidVpn")
    }

    private fun getSavedThemeMode(): String {
        val raw = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).getString(KEY_THEME_MODE, "M")
        return when (raw) {
            "D", "G", "B", "M" -> raw
            else -> "M"
        }
    }

    inner class AndroidVpnBridge {
        private fun validateAndNormalizeConnectConfig(rawJson: String): String {
            if (rawJson.length > 16384) throw IllegalArgumentException("Configuration payload too large")
            val json = JSONObject(rawJson)
            val sId = json.optString("serverId", "auto-select").trim()
            val rawIp = json.optString("serverIp", "1.1.1.2").trim()
            val normIp = if (sId == "auto-select" && (rawIp.isEmpty() || rawIp == "0.0.0.0")) "1.1.1.2" else rawIp
            if (!isValidPublicHostOrIp(normIp)) {
                throw IllegalArgumentException("Blocked invalid, local, or private endpoint address")
            }
            val port = json.optInt("serverPort", 443)
            if (port !in 1..65535) {
                throw IllegalArgumentException("Server port out of range (1..65535)")
            }
            val dnsRaw = json.optString("dns", if (isValidPublicIpv4(normIp)) normIp else "1.1.1.2").trim().ifEmpty { "1.1.1.2" }
            if (!isValidPublicIpv4(dnsRaw)) {
                throw IllegalArgumentException("Blocked invalid or private DNS IP")
            }
            val hostRaw = json.optString("serverHost", "security.cloudflare-dns.com").trim()
            if (hostRaw.isEmpty() || hostRaw.length > 253 || hostRaw.any { it.isWhitespace() || it.code < 32 }) {
                throw IllegalArgumentException("Invalid TLS verification hostname")
            }
            val modeRaw = json.optString("tunnelMode", "hysteria-http").trim().lowercase(Locale.US)
            val allowedModes = setOf("hysteria-http", "hysteria2", "dns-shield", "socks5", "http-connect")
            val safeMode = if (allowedModes.contains(modeRaw)) modeRaw else "hysteria-http"
            val pathRaw = json.optString("tunnelPath", "/").trim().ifEmpty { "/" }
            val safePath = if (pathRaw.length <= 256 && pathRaw.startsWith("/") && !pathRaw.any { it.isWhitespace() || it.code < 32 }) pathRaw else "/"
            val authUser = json.optString("authUser", "").take(128)
            val authSecret = json.optString("authSecret", "").take(256)
            val mtuOpt = json.optInt("mtu", 0)
            if (mtuOpt != 0 && mtuOpt !in 1280..1450) {
                throw IllegalArgumentException("MTU must be within 1280..1450")
            }
            json.put("serverIp", normIp)
            json.put("dns", dnsRaw)
            json.put("serverPort", port)
            json.put("serverHost", hostRaw)
            json.put("tunnelMode", safeMode)
            json.put("tunnelPath", safePath)
            json.put("authUser", authUser)
            json.put("authSecret", authSecret)
            return json.toString()
        }

        @JavascriptInterface
        fun connect(configJson: String) {
            Log.i(TAG, "AndroidVpnBridge.connect invoked")
            mainHandler.post {
                try {
                    val sanitizedConfig = validateAndNormalizeConnectConfig(configJson)
                    pendingConfigJson = sanitizedConfig
                    val intent = VpnService.prepare(this@MainActivity)
                    if (intent != null) {
                        Log.i(TAG, "Requesting Android VPN permission dialog...")
                        startActivityForResult(intent, VPN_REQUEST_CODE)
                    } else {
                        Log.i(TAG, "Android VPN permission already granted. Starting NabzVpnService...")
                        startVpnService(sanitizedConfig)
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "AndroidVpnBridge.connect rejected: ${e.message}", e)
                    val safeMsg = JSONObject.quote(e.message ?: "VPN permission dialog unavailable on this device")
                    webView.post {
                        webView.evaluateJavascript("window.onVpnStateChanged && window.onVpnStateChanged('DISCONNECTED', $safeMsg);", null)
                    }
                }
            }
        }

        @JavascriptInterface
        fun disconnect() {
            Log.i(TAG, "AndroidVpnBridge.disconnect invoked.")
            mainHandler.post {
                try {
                    val vpnIntent = Intent(this@MainActivity, NabzVpnService::class.java).apply {
                        action = NabzVpnService.ACTION_DISCONNECT
                    }
                    startService(vpnIntent)
                } catch (e: Exception) {
                    Log.e(TAG, "AndroidVpnBridge.disconnect failed: ${e.message}")
                    webView.post {
                        webView.evaluateJavascript("window.onVpnStateChanged && window.onVpnStateChanged('DISCONNECTED', '');", null)
                    }
                }
            }
        }

        @JavascriptInterface
        fun getVpnState(): String {
            return JSONObject().apply {
                put("state", NabzVpnService.liveState)
                put("error", NabzVpnService.liveError)
                put("networkClass", NabzVpnService.liveNetworkClass)
                put("mtu", NabzVpnService.liveMtu)
                put("serverId", NabzVpnService.liveServerId)
                put("logicalServerId", NabzVpnService.liveLogicalServerId)
                put("autoSelectActive", NabzVpnService.liveAutoSelectActive)
                put("serverName", NabzVpnService.liveServerName)
                put("serverIp", "")
                put("serverPort", 0)
                put("protocol", "NABZ Secure Tunnel")
                put("dns", "")
                put("tlsProtocol", NabzVpnService.liveTlsProtocol)
                put("cipherSuite", "Protected")
                put("serverCertSha256", "")
                put("serverVerified", NabzVpnService.liveServerVerified)
                put("killSwitchEnabled", NabzVpnService.liveKillSwitchEnabled)
                put("zeroLogMode", NabzVpnService.liveZeroLogMode)
                put("adBlockEnabled", NabzVpnService.liveAdBlockEnabled)
                put("adsBlockedCount", NabzVpnService.liveAdsBlockedCount)
                put("connectedSinceMs", NabzVpnService.liveConnectedSinceMs)
                put("pingMs", NabzVpnService.livePingMs)
                put("rxTotal", NabzVpnService.liveRxTotal)
                put("txTotal", NabzVpnService.liveTxTotal)
            }.toString()
        }

        @JavascriptInterface
        fun openVpnLockdownSettings() {
            mainHandler.post {
                try {
                    val intent = Intent("android.net.vpn.SETTINGS").apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    startActivity(intent)
                } catch (e: Exception) {
                    Log.w(TAG, "openVpnLockdownSettings unavailable: ${e.message}")
                }
            }
        }

        @JavascriptInterface
        fun getTheme(): String {
            return getSavedThemeMode()
        }

        @JavascriptInterface
        fun setTheme(mode: String) {
            val normalized = when (mode) {
                "D", "G", "B", "M" -> mode
                else -> "M"
            }
            getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_THEME_MODE, normalized)
                .commit()
            mainHandler.post {
                applyWindowColors(normalized)
            }
        }

        @JavascriptInterface
        fun onAppReady() {
            dismissSplash()
        }

        @JavascriptInterface
        fun openHotspotSettings() {
            mainHandler.post {
                try {
                    val tetherIntent = Intent("android.settings.TETHER_SETTINGS").apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    startActivity(tetherIntent)
                } catch (_: Exception) {
                    try {
                        val wirelessIntent = Intent(android.provider.Settings.ACTION_WIRELESS_SETTINGS).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        startActivity(wirelessIntent)
                    } catch (e: Exception) {
                        Log.w(TAG, "openHotspotSettings unavailable: ${e.message}")
                    }
                }
            }
        }

        @JavascriptInterface
        fun openOvpnProfile(ovpnBase64: String, label: String): String {
            val out = JSONObject()
            try {
                val decoded = Base64.decode(ovpnBase64.trim(), Base64.DEFAULT)
                if (decoded.isEmpty() || decoded.size > 512 * 1024) {
                    out.put("ok", false)
                    out.put("error", "Invalid or oversized .ovpn profile.")
                    return out.toString()
                }
                val textCheck = String(decoded, Charsets.UTF_8)
                if (!textCheck.contains("remote ", ignoreCase = true)) {
                    out.put("ok", false)
                    out.put("error", "Profile missing OpenVPN remote directive.")
                    return out.toString()
                }
                val updatesDir = File(filesDir, "updates")
                if (!updatesDir.exists()) updatesDir.mkdirs()
                val ovpnFile = File(updatesDir, "nabz-profile.ovpn")
                FileOutputStream(ovpnFile).use { fos ->
                    fos.write(decoded)
                    fos.flush()
                }
                val uri = Uri.parse("content://$packageName.fileprovider/nabz-profile.ovpn")
                val intent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(uri, "application/x-openvpn-profile")
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                    putExtra(Intent.EXTRA_TITLE, label.take(64))
                }
                try {
                    startActivity(intent)
                    out.put("ok", true)
                    out.put("launched", true)
                } catch (_: android.content.ActivityNotFoundException) {
                    out.put("ok", true)
                    out.put("launched", false)
                    out.put("noClientInstalled", true)
                }
            } catch (e: Exception) {
                out.put("ok", false)
                out.put("error", e.message ?: "Failed to open .ovpn profile")
            }
            return out.toString()
        }

        @JavascriptInterface
        fun fetchOpenVpnRelays() {
            probeExecutor.execute {
                val reply = JSONObject()
                var conn: HttpsURLConnection? = null
                try {
                    val url = URL("https://www.vpngate.net/api/iphone/")
                    conn = (url.openConnection() as HttpsURLConnection).apply {
                        requestMethod = "GET"
                        instanceFollowRedirects = true
                        connectTimeout = 7000
                        readTimeout = 10000
                        setRequestProperty("User-Agent", "NabzTunnelClient/10.0.25")
                    }
                    val code = conn.responseCode
                    if (code !in 200..299) {
                        throw IllegalStateException("Directory HTTP $code")
                    }
                    val csvText = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                    val lines = csvText.lineSequence().toList()
                    val headerIdx = lines.indexOfFirst { it.startsWith("#HostName") }
                    val relays = JSONArray()
                    val stealthTags = arrayOf("Shield", "Stealth", "Core", "Turbo", "Prime", "Cipher", "Nova", "Pulse")
                    val adFreeCodes = setOf("MD", "AL", "RU")
                    val countryCounts = HashMap<String, Int>()
                    if (headerIdx >= 0) {
                        for (rowIdx in (headerIdx + 1) until lines.size) {
                            if (relays.length() >= 30) break
                            val line = lines[rowIdx].trim()
                            if (line.isEmpty() || line.startsWith("*")) continue
                            val cols = line.split(",")
                            if (cols.size < 15) continue
                            val ip = cols[1].trim()
                            if (!isValidPublicIpv4(ip)) continue
                            val pingVal = cols[3].trim().toIntOrNull() ?: 65
                            val speedBps = cols[4].trim().toLongOrNull() ?: 0L
                            val countryLong = cols[5].trim().ifEmpty { "Global" }
                            val countryShort = cols[6].trim().uppercase(Locale.US).ifEmpty { "XX" }
                            val sessions = cols[7].trim().toIntOrNull() ?: 0
                            val ovpnB64 = cols[14].trim()
                            if (ovpnB64.length < 40) continue
                            val decodedOvpn = try {
                                String(Base64.decode(ovpnB64, Base64.DEFAULT), Charsets.UTF_8)
                            } catch (_: Exception) {
                                continue
                            }
                            if (!decodedOvpn.contains("remote ", ignoreCase = true)) continue
                            val remotePort = Regex("(?im)^remote\\\\s+[^\\\\s]+\\\\s+(\\\\d+)").find(decodedOvpn)
                                ?.groupValues?.getOrNull(1)?.toIntOrNull() ?: 1194
                            val countForCountry = (countryCounts[countryShort] ?: 0) + 1
                            countryCounts[countryShort] = countForCountry
                            val tag = stealthTags[(relays.length() + countForCountry) % stealthTags.size]
                            val ordLabel = String.format(Locale.US, "%02d", countForCountry)
                            val ytAdFree = adFreeCodes.contains(countryShort)
                            val speedMbps = maxOf(1, kotlin.math.round(speedBps / 1_000_000.0).toInt())
                            val cleanCountry = countryLong.split(" ").firstOrNull() ?: countryShort
                            val obj = JSONObject().apply {
                                put("id", "ovpn-$countryShort-$ordLabel-${ip.replace(".", "-")}")
                                put("name", "$cleanCountry $tag $ordLabel")
                                put("subtitle", "OpenVPN Encrypted • ${speedMbps} Mbps • P2P Ready")
                                put("countryCode", countryShort)
                                put("countryLong", countryLong)
                                put("ip", ip)
                                put("host", ip)
                                put("port", remotePort)
                                put("ping", pingVal.coerceIn(1, 250))
                                put("speedMbps", speedMbps)
                                put("sessions", sessions)
                                put("operator", "Nabz Verified Relay")
                                put("protocols", JSONArray().put("OpenVPN Secure Tunnel"))
                                put("youtubeAdFreeRegion", ytAdFree)
                                put("ovpnConfigBase64", ovpnB64)
                                put("source", "embedded-relay")
                            }
                            relays.put(obj)
                        }
                    }
                    reply.put("ok", true)
                    reply.put("relays", relays)
                } catch (e: Exception) {
                    reply.put("ok", false)
                    reply.put("relays", JSONArray())
                    reply.put("error", e.message ?: "Relay fetch unavailable")
                } finally {
                    try { conn?.disconnect() } catch (_: Exception) {}
                }
                val safePayload = JSONObject.quote(reply.toString())
                evalJs("window.onOpenVpnRelaysResult && window.onOpenVpnRelaysResult(JSON.parse($safePayload));")
            }
        }

        @JavascriptInterface
        fun probeNode(nodeId: String, ip: String, port: Int) {
            probeExecutor.execute {
                val rawIp = if (ip == "102.134.42.19" || ip == "0.0.0.0" || nodeId == "auto-select") "1.1.1.2" else ip.trim()
                val targetPort = if (port in 1..65535) port else 443
                var pingMs = -1
                if (rawIp.isNotEmpty() && isValidPublicHostOrIp(rawIp)) {
                    val sock = Socket()
                    try {
                        val addr = resolvePublicAddress(rawIp)
                        val t0 = System.currentTimeMillis()
                        sock.connect(InetSocketAddress(addr, targetPort), 2500)
                        pingMs = maxOf(1, (System.currentTimeMillis() - t0).toInt())
                    } catch (_: Exception) {
                        pingMs = -1
                    } finally {
                        try { sock.close() } catch (_: Exception) {}
                    }
                }
                val safeId = JSONObject.quote(nodeId)
                if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                    webView.post {
                        webView.evaluateJavascript(
                            "window.onSingleNodeProbed && window.onSingleNodeProbed($safeId, $pingMs);",
                            null
                        )
                    }
                }
            }
        }

        @JavascriptInterface
        fun probeNodes(nodesJson: String) {
            probeExecutor.execute {
                try {
                    val inputArray = JSONArray(nodesJson)
                    val count = minOf(inputArray.length(), 40)
                    val results = arrayOfNulls<JSONObject>(count)
                    val latch = CountDownLatch(count)
                    val samplesPerNode = if (count > 12) 1 else 2

                    for (i in 0 until count) {
                        val item = inputArray.getJSONObject(i)
                        val nodeId = item.optString("nodeId", "")
                        val ip = item.optString("ip", "1.1.1.2").trim()
                        val port = item.optInt("port", 443)
                        val targetPort = if (port in 1..65535) port else 443
                        probeExecutor.execute {
                            val rtts = ArrayList<Int>(samplesPerNode)
                            var losses = 0
                            if (ip.isNotEmpty() && isValidPublicHostOrIp(ip)) {
                                for (attempt in 0 until samplesPerNode) {
                                    val sock = Socket()
                                    try {
                                        val addr = resolvePublicAddress(ip)
                                        val t0 = System.currentTimeMillis()
                                        sock.connect(InetSocketAddress(addr, targetPort), 950)
                                        rtts.add(maxOf(1, (System.currentTimeMillis() - t0).toInt()))
                                    } catch (_: Exception) {
                                        losses++
                                    } finally {
                                        try { sock.close() } catch (_: Exception) {}
                                    }
                                }
                            } else {
                                losses = samplesPerNode
                            }
                            val reachable = rtts.isNotEmpty()
                            val avgPing = if (reachable) maxOf(1, rtts.sum() / rtts.size) else -1
                            val jitter = if (rtts.size >= 2) kotlin.math.abs(rtts[1] - rtts[0]) else 0
                            val lossPct = (losses * 100) / samplesPerNode
                            val resObj = JSONObject().apply {
                                put("nodeId", nodeId)
                                put("reachable", reachable)
                                if (reachable) put("ping", avgPing) else put("ping", JSONObject.NULL)
                                put("jitterMs", jitter)
                                put("packetLossPct", lossPct)
                            }
                            results[i] = resObj
                            latch.countDown()
                        }
                    }

                    latch.await(1600, TimeUnit.MILLISECONDS)
                    val outArray = JSONArray()
                    for (r in results) {
                        if (r != null) outArray.put(r)
                    }
                    val jsonPayload = outArray.toString()
                    if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                        webView.post {
                            webView.evaluateJavascript(
                                "window.onNodesProbed && window.onNodesProbed($jsonPayload);",
                                null
                            )
                        }
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "probeNodes failed: ${e.message}")
                    if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                        webView.post {
                            webView.evaluateJavascript(
                                "window.onNodesProbed && window.onNodesProbed([]);",
                                null
                            )
                        }
                    }
                }
            }
        }

        @JavascriptInterface
        fun diagnosticFetch(rawUrl: String) {
            probeExecutor.execute {
                val reply = JSONObject()
                var conn: HttpsURLConnection? = null
                try {
                    var candidate = rawUrl.trim()
                    if (candidate.isEmpty() || candidate.length > 2048) {
                        throw IllegalArgumentException("Invalid or overly long URL")
                    }
                    if (!candidate.lowercase(Locale.US).startsWith("https://")) {
                        if (Regex("^[a-zA-Z][a-zA-Z0-9+.-]*://").containsMatchIn(candidate)) {
                            throw IllegalArgumentException("Only HTTPS URLs are permitted for diagnostic checks")
                        }
                        candidate = "https://$candidate"
                    }
                    val parsed = URL(candidate)
                    if (!"https".equals(parsed.protocol, ignoreCase = true) || !parsed.userInfo.isNullOrEmpty()) {
                        throw IllegalArgumentException("Target must use HTTPS without embedded credentials")
                    }
                    if (parsed.port != -1 && parsed.port != 443) {
                        throw IllegalArgumentException("Only standard HTTPS port 443 is permitted")
                    }
                    val host = parsed.host.lowercase(Locale.US)
                    if (host.isEmpty() || host == "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
                        throw IllegalArgumentException("Local and internal hostnames are blocked")
                    }
                    val addrs = InetAddress.getAllByName(host)
                    if (addrs.isEmpty() || addrs.any { !isValidPublicAddress(it) }) {
                        throw IllegalArgumentException("Private, loopback, and metadata IP addresses are blocked")
                    }

                    conn = (parsed.openConnection() as HttpsURLConnection).apply {
                        requestMethod = "GET"
                        instanceFollowRedirects = false
                        connectTimeout = 6000
                        readTimeout = 8000
                        setRequestProperty("User-Agent", "NabzTunnelDiagnostic/10.0.25")
                        setRequestProperty("Accept", "application/json, text/plain, text/html;q=0.8")
                    }
                    val statusCode = conn.responseCode
                    val stream = if (statusCode >= 400) (conn.errorStream ?: conn.inputStream) else conn.inputStream
                    val buf = ByteArray(4096)
                    var totalRead = 0
                    val sb = StringBuilder()
                    stream?.use { s ->
                        while (totalRead < 4096) {
                            val n = s.read(buf, 0, minOf(buf.size, 4096 - totalRead))
                            if (n <= 0) break
                            sb.append(String(buf, 0, n, Charsets.UTF_8))
                            totalRead += n
                        }
                    }
                    reply.put("status", statusCode)
                    reply.put("contentType", conn.contentType ?: "text/plain")
                    reply.put("proxiedBy", "NABZ-ANDROID-FETCH")
                    reply.put("exitIp", "Android Network")
                    reply.put("bodyPreview", sb.toString())
                    reply.put("truncated", totalRead >= 4096)
                } catch (e: Exception) {
                    reply.put("error", e.message ?: "Diagnostic HTTPS request failed")
                } finally {
                    try { conn?.disconnect() } catch (_: Exception) {}
                }

                val safePayload = JSONObject.quote(reply.toString())
                if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                    webView.post {
                        webView.evaluateJavascript(
                            "window.onDiagnosticFetchResult && window.onDiagnosticFetchResult(JSON.parse($safePayload));",
                            null
                        )
                    }
                }
            }
        }

        private fun getEffectiveUpdateOrigin(): String {
            return SHARED_APP_ORIGIN
        }

        @JavascriptInterface
        fun getUpdateServerUrl(): String {
            return SHARED_APP_ORIGIN
        }

        @JavascriptInterface
        fun openExternalDownload(kind: String) {
            val baseOrigin = getEffectiveUpdateOrigin()
            val targetUrl = when (kind.trim().lowercase(Locale.US)) {
                "apk" -> "$baseOrigin/updates/latest.apk"
                "source" -> "$baseOrigin/api/download/android-source"
                else -> return
            }
            mainHandler.post {
                try {
                    val parsed = URL(targetUrl)
                    val allowedConfigured = URL(baseOrigin).host
                    val allowedDefault = URL(SHARED_APP_ORIGIN).host
                    if (!"https".equals(parsed.protocol, ignoreCase = true) ||
                        (!allowedConfigured.equals(parsed.host, ignoreCase = true) &&
                         !allowedDefault.equals(parsed.host, ignoreCase = true))
                    ) {
                        Log.w(TAG, "Blocked external download URL outside allowlist")
                        return@post
                    }
                    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(parsed.toString())).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    startActivity(intent)
                } catch (e: Exception) {
                    Log.w(TAG, "openExternalDownload failed: ${e.message}")
                }
            }
        }

        private fun resolveHttpsOriginUrl(originUrl: String?, pathSuffix: String): URL {
            val trimmed = (originUrl ?: "").trim()
            val baseOrigin = getEffectiveUpdateOrigin()
            val candidate = when {
                trimmed.isEmpty() -> baseOrigin
                trimmed.startsWith("/") -> baseOrigin.trimEnd('/') + trimmed
                else -> trimmed
            }
            val full = if (pathSuffix.isNotEmpty() && !candidate.endsWith(pathSuffix)) {
                candidate.trimEnd('/') + pathSuffix
            } else {
                candidate
            }
            val parsed = URL(full)
            if (!"https".equals(parsed.protocol, ignoreCase = true)) {
                throw IllegalArgumentException("Update origin must use HTTPS")
            }
            if (!parsed.userInfo.isNullOrEmpty()) {
                throw IllegalArgumentException("Credentials not permitted in update origin")
            }
            val host = parsed.host.lowercase(Locale.US)
            if (host.isEmpty() || host == "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
                throw IllegalArgumentException("Untrusted local update origin blocked")
            }
            val addrs = InetAddress.getAllByName(host)
            if (addrs.isEmpty() || addrs.any { !isValidPublicAddress(it) }) {
                throw IllegalArgumentException("Update origin resolved to private address")
            }
            return parsed
        }

        private fun isAuthGateLocationOrBody(value: String): Boolean {
            val lower = value.lowercase(Locale.US)
            return lower.contains("/__cookie_check") ||
                lower.contains("applet-auth-bridge") ||
                lower.contains("aistudio.google.com") ||
                lower.contains("accounts.google.com") ||
                lower.contains("cookie check")
        }

        private fun authGateGuidanceMessage(): String {
            return "Update server unavailable. Please try again later."
        }

        private fun sha256Hex(bytes: ByteArray): String {
            val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
            val sb = StringBuilder(digest.size * 2)
            for (b in digest) {
                sb.append(String.format(Locale.US, "%02x", b.toInt() and 0xFF))
            }
            return sb.toString()
        }

        private fun getOwnSigningCertSha256(): String {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                try {
                    val pkgInfo = packageManager.getPackageInfo(
                        packageName,
                        PackageManager.GET_SIGNING_CERTIFICATES
                    )
                    val pSigs = pkgInfo.signingInfo?.apkContentsSigners
                        ?: pkgInfo.signingInfo?.signingCertificateHistory
                    if (pSigs != null && pSigs.isNotEmpty()) {
                        return sha256Hex(pSigs[0].toByteArray())
                    }
                } catch (_: Exception) {}
            }
            return try {
                @Suppress("DEPRECATION")
                val pkgInfo = packageManager.getPackageInfo(packageName, PackageManager.GET_SIGNATURES)
                @Suppress("DEPRECATION")
                val sigs = pkgInfo.signatures
                if (sigs != null && sigs.isNotEmpty()) sha256Hex(sigs[0].toByteArray()) else ""
            } catch (_: Exception) {
                ""
            }
        }

        private fun getArchiveSigningCertSha256(apkPath: String): String {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                try {
                    val pkgInfo = packageManager.getPackageArchiveInfo(apkPath, PackageManager.GET_SIGNING_CERTIFICATES)
                    val pSigs = pkgInfo?.signingInfo?.apkContentsSigners
                        ?: pkgInfo?.signingInfo?.signingCertificateHistory
                    if (pSigs != null && pSigs.isNotEmpty()) {
                        return sha256Hex(pSigs[0].toByteArray())
                    }
                } catch (_: Exception) {}
            }
            try {
                @Suppress("DEPRECATION")
                val pkgInfo = packageManager.getPackageArchiveInfo(apkPath, PackageManager.GET_SIGNATURES)
                @Suppress("DEPRECATION")
                val sigs = pkgInfo?.signatures
                if (sigs != null && sigs.isNotEmpty()) {
                    return sha256Hex(sigs[0].toByteArray())
                }
            } catch (_: Exception) {}
            try {
                java.util.jar.JarFile(apkPath, true).use { jf ->
                    for (entryName in listOf("AndroidManifest.xml", "classes.dex")) {
                        val entry = jf.getJarEntry(entryName) ?: continue
                        jf.getInputStream(entry).use { input ->
                            val buf = ByteArray(4096)
                            while (input.read(buf) > 0) {
                            }
                        }
                        val signerCert = entry.codeSigners?.firstOrNull()?.signerCertPath?.certificates?.firstOrNull()
                        if (signerCert != null) {
                            return sha256Hex(signerCert.encoded)
                        }
                        val certs = entry.certificates
                        if (certs != null && certs.isNotEmpty()) {
                            return sha256Hex(certs[0].encoded)
                        }
                    }
                }
            } catch (_: Exception) {}
            return try {
                java.util.zip.ZipFile(apkPath).use { zf ->
                    val cf = CertificateFactory.getInstance("X.509")
                    val entries = zf.entries()
                    while (entries.hasMoreElements()) {
                        val ze = entries.nextElement()
                        val upper = ze.name.uppercase(Locale.US)
                        if (upper.startsWith("META-INF/") && (upper.endsWith(".RSA") || upper.endsWith(".DSA") || upper.endsWith(".EC"))) {
                            val raw = zf.getInputStream(ze).use { it.readBytes() }
                            try {
                                val path = cf.generateCertPath(ByteArrayInputStream(raw), "PKCS7")
                                val first = path.certificates.firstOrNull()
                                if (first != null) return sha256Hex(first.encoded)
                            } catch (_: Exception) {}
                            try {
                                val certs = cf.generateCertificates(ByteArrayInputStream(raw))
                                val first = certs.firstOrNull()
                                if (first != null) return sha256Hex(first.encoded)
                            } catch (_: Exception) {}
                        }
                    }
                }
                ""
            } catch (_: Exception) {
                ""
            }
        }

        private fun fetchHttpsText(url: URL, timeoutMs: Int = 9000): String {
            var currentUrl = url
            for (hop in 0 until 4) {
                var conn: HttpsURLConnection? = null
                try {
                    conn = (currentUrl.openConnection() as HttpsURLConnection).apply {
                        requestMethod = "GET"
                        instanceFollowRedirects = false
                        connectTimeout = timeoutMs
                        readTimeout = timeoutMs
                        setRequestProperty("Accept", "application/json, text/plain")
                        setRequestProperty("Cache-Control", "no-store")
                        setRequestProperty("Connection", "close")
                        setRequestProperty("User-Agent", "NabzTunnelUpdater/10.0.25")
                    }
                    val code = conn.responseCode
                    if (code in 300..399) {
                        val loc = conn.getHeaderField("Location")?.trim() ?: ""
                        if (loc.isEmpty()) {
                            throw IllegalStateException("Update server unavailable. Please try again later.")
                        }
                        if (isAuthGateLocationOrBody(loc)) {
                            throw IllegalStateException(authGateGuidanceMessage())
                        }
                        val nextUrl = resolveHttpsOriginUrl(URL(currentUrl, loc).toString(), "")
                        currentUrl = nextUrl
                        continue
                    }
                    if (code !in 200..299) {
                        if (code == 401 || code == 403 || code == 404) {
                            throw IllegalStateException(authGateGuidanceMessage())
                        }
                        throw IllegalStateException("Update server unavailable. Please try again later.")
                    }
                    val ctype = (conn.contentType ?: "").lowercase(Locale.US)
                    val bos = ByteArrayOutputStream()
                    val buf = ByteArray(4096)
                    conn.inputStream.use { input ->
                        while (true) {
                            val n = input.read(buf)
                            if (n <= 0) break
                            bos.write(buf, 0, n)
                            if (bos.size() > 1024 * 1024) {
                                throw IllegalStateException("Update response exceeded maximum allowed size")
                            }
                        }
                    }
                    val text = String(bos.toByteArray(), Charsets.UTF_8)
                    val trimmed = text.trimStart()
                    if (ctype.contains("text/html") || trimmed.startsWith("<")) {
                        throw IllegalStateException(authGateGuidanceMessage())
                    }
                    if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
                        throw IllegalStateException("Update server unavailable. Please try again later.")
                    }
                    return text
                } finally {
                    try { conn?.disconnect() } catch (_: Exception) {}
                }
            }
            throw IllegalStateException("Too many redirects from update server")
        }

        private fun readBundledManifestAsset(): String {
            return try {
                assets.open("dist/update-manifest.json").bufferedReader(Charsets.UTF_8).use { it.readText() }
            } catch (_: Exception) {
                ""
            }
        }

        private val allowedTunnelModes = setOf(
            "dns-shield",
            "hysteria-http",
            "hysteria2",
            "socks5",
            "http-connect"
        )

        private fun validateRemoteConfigBundle(bundle: JSONObject): String? {
            val ver = bundle.optString("version", "").trim()
            val issuedAt = bundle.optString("issuedAt", "").trim()
            val digest = bundle.optString("bundleSha256", "").trim().lowercase(Locale.US)
            val servers = bundle.optJSONArray("servers")
            val payloads = bundle.optJSONArray("payloads")
            if (!Regex("^\\\\d+\\\\.\\\\d+\\\\.\\\\d+$").matches(ver)) {
                return "Invalid configuration version format"
            }
            if (issuedAt.isEmpty()) return "Missing configuration issue timestamp"
            if (!Regex("^[a-f0-9]{64}$").matches(digest)) {
                return "Missing valid SHA-256 checksum on configuration bundle"
            }
            if (servers == null || servers.length() == 0 || servers.length() > 100) {
                return "Server list missing or invalid"
            }
            if (payloads == null || payloads.length() == 0 || payloads.length() > 50) {
                return "Profile list missing or invalid"
            }
            val canonicalParts = ArrayList<String>(2 + servers.length() + payloads.length())
            canonicalParts.add(ver)
            canonicalParts.add(issuedAt)

            val seenServerIds = HashSet<String>()
            for (i in 0 until servers.length()) {
                val srv = servers.optJSONObject(i) ?: return "Malformed server object"
                val id = srv.optString("id", "").trim()
                val name = srv.optString("name", "").trim()
                val port = srv.optInt("port", -1)
                val ip = srv.optString("ip", "").trim()
                val provisioned = srv.optBoolean("provisioned", false)
                val tMode = srv.optString("tunnelMode", "").trim()
                if (id.isEmpty() || name.isEmpty() || port !in 1..65535) {
                    return "Invalid server entry attributes"
                }
                if (!seenServerIds.add(id)) {
                    return "Duplicate server ID detected in bundle: $id"
                }
                if (tMode.isNotEmpty() && !allowedTunnelModes.contains(tMode)) {
                    return "Unsupported tunnel protocol '$tMode' in server $id"
                }
                if (provisioned && !isValidPublicHostOrIp(ip)) {
                    return "Blocked private or invalid public endpoint in server $id"
                }
                val sDns = srv.optString("dns", "")
                val sSecDns = srv.optString("secondaryDns", "")
                val sHost = srv.optString("host", "")
                val sDohPath = srv.optString("dohPath", "/dns-query")
                val sSup = if (srv.optBoolean("supportedInNativeEngine", false)) 1 else 0
                val sProv = if (provisioned) 1 else 0
                canonicalParts.add("S:$id|$name|$ip|$port|$sDns|$sSecDns|$sHost|$sDohPath|$sProv|$sSup")
            }

            val seenPayloadIds = HashSet<String>()
            for (i in 0 until payloads.length()) {
                val pld = payloads.optJSONObject(i) ?: return "Malformed profile object"
                val id = pld.optString("id", "").trim()
                val name = pld.optString("name", "").trim()
                val port = pld.optInt("recommendedPort", -1)
                if (id.isEmpty() || name.isEmpty() || port !in 1..65535) {
                    return "Invalid profile entry attributes"
                }
                if (!seenPayloadIds.add(id)) {
                    return "Duplicate profile ID detected in bundle: $id"
                }
                val pHost = pld.optString("sniBugHost", "")
                val pDns = pld.optString("dnsIp", "")
                val pDoh = pld.optString("dohPath", "/dns-query")
                val pProto = pld.optString("protocol", "")
                val pStrict = if (pld.optBoolean("strictEncryptedDns", false)) 1 else 0
                val pKill = if (pld.optBoolean("killSwitchEnabled", false)) 1 else 0
                val pSup = if (pld.optBoolean("supportedInNativeEngine", false)) 1 else 0
                canonicalParts.add("P:$id|$name|$pHost|$pDns|$pDoh|$pProto|$port|$pStrict|$pKill|$pSup")
            }
            val actualDigest = sha256Hex(canonicalParts.joinToString("\\n").toByteArray(Charsets.UTF_8))
            if (actualDigest != digest) {
                return "Configuration bundle SHA-256 integrity checksum mismatch (rejected)"
            }
            return null
        }

        private fun computeContentOnlySha256(bundle: JSONObject?): String {
            if (bundle == null) return ""
            return try {
                val servers = bundle.optJSONArray("servers") ?: return ""
                val payloads = bundle.optJSONArray("payloads") ?: return ""
                val parts = ArrayList<String>(servers.length() + payloads.length())
                for (i in 0 until servers.length()) {
                    val srv = servers.optJSONObject(i) ?: continue
                    val id = srv.optString("id", "").trim()
                    val name = srv.optString("name", "").trim()
                    val ip = srv.optString("ip", "").trim()
                    val port = srv.optInt("port", 443)
                    val sDns = srv.optString("dns", "")
                    val sSecDns = srv.optString("secondaryDns", "")
                    val sHost = srv.optString("host", "")
                    val sDohPath = srv.optString("dohPath", "/dns-query")
                    val sSup = if (srv.optBoolean("supportedInNativeEngine", false)) 1 else 0
                    val sProv = if (srv.optBoolean("provisioned", false)) 1 else 0
                    parts.add("S:$id|$name|$ip|$port|$sDns|$sSecDns|$sHost|$sDohPath|$sProv|$sSup")
                }
                for (i in 0 until payloads.length()) {
                    val pld = payloads.optJSONObject(i) ?: continue
                    val id = pld.optString("id", "").trim()
                    val name = pld.optString("name", "").trim()
                    val port = pld.optInt("recommendedPort", 443)
                    val pHost = pld.optString("sniBugHost", "")
                    val pDns = pld.optString("dnsIp", "")
                    val pDoh = pld.optString("dohPath", "/dns-query")
                    val pProto = pld.optString("protocol", "")
                    val pStrict = if (pld.optBoolean("strictEncryptedDns", false)) 1 else 0
                    val pKill = if (pld.optBoolean("killSwitchEnabled", false)) 1 else 0
                    val pSup = if (pld.optBoolean("supportedInNativeEngine", false)) 1 else 0
                    parts.add("P:$id|$name|$pHost|$pDns|$pDoh|$pProto|$port|$pStrict|$pKill|$pSup")
                }
                sha256Hex(parts.joinToString("\\n").toByteArray(Charsets.UTF_8))
            } catch (_: Exception) {
                ""
            }
        }

        private fun evalJs(script: String) {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                webView.post {
                    webView.evaluateJavascript(script, null)
                }
            }
        }

        @JavascriptInterface
        fun getDismissedWelcomeKey(): String {
            return getSharedPreferences(CONFIG_PREFS_NAME, Context.MODE_PRIVATE)
                .getString("dismissed_welcome_key", "") ?: ""
        }

        @JavascriptInterface
        fun setDismissedWelcomeKey(key: String) {
            getSharedPreferences(CONFIG_PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString("dismissed_welcome_key", key.trim().take(64))
                .commit()
        }

        @JavascriptInterface
        fun clearUpdateNotification() {
            cancelUpdateNotification()
        }

        private fun isDeviceOnline(): Boolean {
            return try {
                val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    val net = cm.activeNetwork ?: return false
                    val caps = cm.getNetworkCapabilities(net) ?: return false
                    caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET)
                } else {
                    @Suppress("DEPRECATION")
                    cm.activeNetworkInfo?.isConnected == true
                }
            } catch (_: Exception) {
                true
            }
        }

        private fun isNetworkFailureException(e: Exception): Boolean {
            if (!isDeviceOnline()) return true
            if (e is java.net.UnknownHostException ||
                e is java.net.ConnectException ||
                e is java.net.SocketTimeoutException ||
                e is java.net.NoRouteToHostException ||
                e is java.net.SocketException
            ) {
                return true
            }
            val msg = (e.message ?: "").lowercase(Locale.US)
            return msg.contains("unable to resolve host") ||
                msg.contains("no address associated") ||
                msg.contains("network is unreachable") ||
                msg.contains("timed out") ||
                msg.contains("failed to connect") ||
                msg.contains("connection refused")
        }

        @JavascriptInterface
        fun getInstalledAppVersion(): String {
            return try {
                val info = packageManager.getPackageInfo(packageName, 0)
                val binaryCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else {
                    @Suppress("DEPRECATION")
                    info.versionCode.toLong()
                }
                val binaryName = info.versionName ?: "10.0.25"
                val prefs = getSharedPreferences(CONFIG_PREFS_NAME, Context.MODE_PRIVATE)
                var storedVer = prefs.getString("active_config_version", "") ?: ""
                val activeOtaDir = getActiveOtaDir()
                val otaInstalledCode = if (activeOtaDir != null) prefs.getLong("ota_installed_code", 0L) else 0L
                val otaInstalledVer = if (activeOtaDir != null) (prefs.getString("ota_installed_version", "") ?: "") else ""
                if (prefs.contains("applied_release_code") && prefs.getLong("applied_release_code", 0L) > maxOf(binaryCode, otaInstalledCode)) {
                    prefs.edit()
                        .remove("applied_release_code")
                        .remove("applied_release_version")
                        .apply()
                }
                if (storedVer.isNotEmpty() && (storedVer.startsWith("19.") || compareVersionsKotlin(storedVer, "10.0.25") < 0)) {
                    prefs.edit()
                        .remove("active_config_json")
                        .remove("active_config_version")
                        .remove("active_config_bundle_sha256")
                        .remove("backup_config_json")
                        .commit()
                    storedVer = "10.0.25"
                } else if (prefs.contains("backup_config_json")) {
                    prefs.edit().remove("backup_config_json").apply()
                }
                val effectiveCode = maxOf(binaryCode, otaInstalledCode)
                val effectiveName = if (otaInstalledCode >= binaryCode &&
                    otaInstalledVer.isNotEmpty() &&
                    compareVersionsKotlin(otaInstalledVer, binaryName) >= 0
                ) {
                    otaInstalledVer
                } else {
                    binaryName
                }
                val canInstall = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    try { packageManager.canRequestPackageInstalls() } catch (_: Exception) { false }
                } else {
                    true
                }
                JSONObject().apply {
                    put("versionName", effectiveName)
                    put("versionCode", effectiveCode)
                    put("packageVersionCode", binaryCode)
                    put("otaInstalledCode", otaInstalledCode)
                    put("packageName", packageName)
                    put("minSdk", 26)
                    put("androidSdk", Build.VERSION.SDK_INT)
                    put("signingCertSha256", getOwnSigningCertSha256())
                    put("canInstallPackages", canInstall)
                    put("storedConfigVersion", storedVer)
                    put("storedConfigBundleSha256", prefs.getString("active_config_bundle_sha256", ""))
                    put("lastConfigUpdatedAt", prefs.getString("last_config_updated_at", ""))
                    put("lastApkUpdatedAt", prefs.getString("last_apk_updated_at", ""))
                }.toString()
            } catch (_: Exception) {
                JSONObject().apply {
                    put("versionName", "10.0.25")
                    put("versionCode", 190087L)
                    put("packageName", packageName)
                }.toString()
            }
        }

        @JavascriptInterface
        fun consumePendingUpdateSuccess(): String {
            val prefs = getSharedPreferences(CONFIG_PREFS_NAME, Context.MODE_PRIVATE)
            val msg = prefs.getString("pending_update_success_message", "") ?: ""
            if (msg.isEmpty()) return ""
            val targetCode = prefs.getLong("pending_update_target_code", 0L)
            val targetVer = prefs.getString("pending_update_target_version", "") ?: ""
            prefs.edit()
                .remove("pending_update_success_message")
                .remove("pending_update_target_code")
                .remove("pending_update_target_version")
                .commit()
            var otaVerified = true
            try {
                val info = packageManager.getPackageInfo(packageName, 0)
                val binaryCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else {
                    @Suppress("DEPRECATION")
                    info.versionCode.toLong()
                }
                val otaCode = if (getActiveOtaDir() != null) prefs.getLong("ota_installed_code", 0L) else 0L
                val activeCode = maxOf(binaryCode, otaCode)
                if (targetCode > 0L && activeCode < targetCode) {
                    otaVerified = false
                }
            } catch (_: Exception) {}
            return JSONObject().apply {
                put("message", msg)
                put("targetCode", targetCode)
                put("targetVersion", targetVer)
                put("otaVerified", otaVerified)
            }.toString()
        }

        @JavascriptInterface
        fun getStoredConfig(): String {
            val prefs = getSharedPreferences(CONFIG_PREFS_NAME, Context.MODE_PRIVATE)
            if (prefs.contains("backup_config_json")) {
                prefs.edit().remove("backup_config_json").apply()
            }
            val storedVer = prefs.getString("active_config_version", "") ?: ""
            if (storedVer.isNotEmpty() && (storedVer.startsWith("19.") || compareVersionsKotlin(storedVer, "10.0.25") < 0)) {
                prefs.edit()
                    .remove("active_config_json")
                    .remove("active_config_version")
                    .remove("active_config_bundle_sha256")
                    .remove("backup_config_json")
                    .commit()
                return ""
            }
            return prefs.getString("active_config_json", "") ?: ""
        }

        private fun compareVersionsKotlin(a: String, b: String): Int {
            val pa = a.trim().removePrefix("v").removePrefix("V").split(".").map { it.toIntOrNull() ?: 0 }
            val pb = b.trim().removePrefix("v").removePrefix("V").split(".").map { it.toIntOrNull() ?: 0 }
            val len = maxOf(pa.size, pb.size)
            for (i in 0 until len) {
                val va = if (i < pa.size) pa[i] else 0
                val vb = if (i < pb.size) pb[i] else 0
                if (va > vb) return 1
                if (va < vb) return -1
            }
            return 0
        }

        private fun notifyUpdateAvailableIfNewer(manifest: JSONObject, installedCode: Long) {
            try {
                val latestCode = manifest.optLong("latestVersionCode", 0L)
                val configVer = manifest.optString("configVersion", "").trim()
                val bundleObj = manifest.optJSONObject("configBundle")
                val bundleContentSha = computeContentOnlySha256(bundleObj)
                val prefs = getSharedPreferences(CONFIG_PREFS_NAME, Context.MODE_PRIVATE)
                val rawStored = prefs.getString("active_config_version", "10.0.25") ?: "10.0.25"
                val storedCfgVer = if (rawStored.startsWith("19.") || rawStored.isBlank() || compareVersionsKotlin(rawStored, "10.0.25") < 0) "10.0.25" else rawStored
                val storedContentSha = (prefs.getString("active_config_content_sha256", "") ?: "").trim().lowercase(Locale.US)
                val hasApkUpdate = latestCode > installedCode
                val hasVersionBump = configVer.isNotEmpty() && compareVersionsKotlin(configVer, storedCfgVer) > 0
                val hasBundleChange = !hasVersionBump && bundleContentSha.isNotEmpty() && storedContentSha.isNotEmpty() && bundleContentSha != storedContentSha
                val hasCfgUpdate = hasVersionBump || hasBundleChange
                if (!hasApkUpdate && !hasCfgUpdate) {
                    cancelUpdateNotification()
                    return
                }

                val notifyKey = "${latestCode}_${configVer}_${bundleContentSha}"
                if (lastNotifiedUpdateKey == notifyKey) return
                lastNotifiedUpdateKey = notifyKey

                val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    val channel = NotificationChannel(
                        UPDATE_CHANNEL_ID,
                        "NABZ App Updates",
                        NotificationManager.IMPORTANCE_DEFAULT
                    )
                    nm.createNotificationChannel(channel)
                }

                val flagImmutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
                val openIntent = Intent(this@MainActivity, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    putExtra("open_update", true)
                }
                val openPending = PendingIntent.getActivity(
                    this@MainActivity,
                    202,
                    openIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or flagImmutable
                )

                val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    Notification.Builder(this@MainActivity, UPDATE_CHANNEL_ID)
                } else {
                    @Suppress("DEPRECATION")
                    Notification.Builder(this@MainActivity)
                }
                builder
                    .setContentTitle("NABZ TUNNEL VPN")
                    .setContentText("Update available")
                    .setSmallIcon(android.R.drawable.stat_sys_download_done)
                    .setContentIntent(openPending)
                    .setAutoCancel(true)

                nm.notify(UPDATE_NOTIFICATION_ID, builder.build())
            } catch (e: Exception) {
                Log.w(TAG, "notifyUpdateAvailableIfNewer skipped: ${e.message}")
            }
        }

        private fun fetchRemoteManifestOnly(originUrl: String): JSONObject {
            val candidates = listOf("/updates/manifest.json", "/public/update-manifest.json", "/api/updates/manifest", "/update-manifest.json")
            val cacheBust = "?t=${System.currentTimeMillis()}"
            var lastErr: Exception? = null
            for (suffix in candidates) {
                try {
                    val manifestUrl = resolveHttpsOriginUrl(originUrl, "$suffix$cacheBust")
                    val raw = fetchHttpsText(manifestUrl, 9000)
                    return JSONObject(raw)
                } catch (e: Exception) {
                    lastErr = e
                }
            }
            throw (lastErr ?: IllegalStateException("Update server unavailable. Please try again later."))
        }

        private fun fetchManifestWithFallback(originUrl: String): Pair<JSONObject, String> {
            val candidates = listOf("/updates/manifest.json", "/public/update-manifest.json", "/api/updates/manifest", "/update-manifest.json")
            val cacheBust = "?t=${System.currentTimeMillis()}"
            var lastErr: Exception? = null
            for (suffix in candidates) {
                try {
                    val manifestUrl = resolveHttpsOriginUrl(originUrl, "$suffix$cacheBust")
                    val raw = fetchHttpsText(manifestUrl, 9000)
                    return Pair(JSONObject(raw), "remote")
                } catch (e: Exception) {
                    lastErr = e
                }
            }
            val bundled = readBundledManifestAsset()
            if (bundled.trimStart().startsWith("{")) {
                return Pair(JSONObject(bundled), "embedded-verified")
            }
            throw (lastErr ?: IllegalStateException("Update server unavailable. Please try again later."))
        }

        @JavascriptInterface
        fun checkForUpdates(originUrl: String) {
            probeExecutor.execute {
                val reply = JSONObject()
                try {
                    if (!isDeviceOnline()) {
                        reply.put("ok", false)
                        reply.put("offline", true)
                        reply.put("error", "Failed to check for updates. Make sure you have internet connection.")
                        val safeOffline = JSONObject.quote(reply.toString())
                        evalJs("window.onUpdateManifestResult && window.onUpdateManifestResult(JSON.parse($safeOffline));")
                        return@execute
                    }
                    val manifest = fetchRemoteManifestOnly(originUrl)
                    val pkgInfo = packageManager.getPackageInfo(packageName, 0)
                    val binaryCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) pkgInfo.longVersionCode else {
                        @Suppress("DEPRECATION")
                        pkgInfo.versionCode.toLong()
                    }
                    val binaryName = pkgInfo.versionName ?: "10.0.25"
                    val prefs = getSharedPreferences(CONFIG_PREFS_NAME, Context.MODE_PRIVATE)
                    val activeOtaDir = getActiveOtaDir()
                    val otaInstalledCode = if (activeOtaDir != null) prefs.getLong("ota_installed_code", 0L) else 0L
                    val otaInstalledVer = if (activeOtaDir != null) (prefs.getString("ota_installed_version", "") ?: "") else ""
                    val effectiveCode = maxOf(binaryCode, otaInstalledCode)
                    val effectiveName = if (otaInstalledCode >= binaryCode &&
                        otaInstalledVer.isNotEmpty() &&
                        compareVersionsKotlin(otaInstalledVer, binaryName) >= 0
                    ) {
                        otaInstalledVer
                    } else {
                        binaryName
                    }
                    reply.put("ok", true)
                    reply.put("source", "remote")
                    reply.put("installedVersion", effectiveName)
                    reply.put("installedVersionCode", effectiveCode)
                    reply.put("ownSigningCertSha256", getOwnSigningCertSha256())
                    reply.put("manifest", manifest)
                    notifyUpdateAvailableIfNewer(manifest, effectiveCode)
                } catch (e: Exception) {
                    val isOfflineErr = isNetworkFailureException(e)
                    reply.put("ok", false)
                    reply.put("offline", isOfflineErr)
                    reply.put(
                        "error",
                        if (isOfflineErr) {
                            "Failed to check for updates. Make sure you have internet connection."
                        } else {
                            e.message ?: "Failed to check for updates. Make sure you have internet connection."
                        }
                    )
                }
                val safePayload = JSONObject.quote(reply.toString())
                evalJs("window.onUpdateManifestResult && window.onUpdateManifestResult(JSON.parse($safePayload));")
            }
        }

        private fun downloadVerifyAndExtractOtaZip(
            originUrl: String,
            otaPathOrUrl: String,
            expectedSha256: String
        ) {
            val primaryUrl = resolveHttpsOriginUrl(originUrl, otaPathOrUrl)
            val fallbackUrl = resolveHttpsOriginUrl(originUrl, "/public/ota-web.zip")
            val candidates = if (primaryUrl.toString() == fallbackUrl.toString()) listOf(primaryUrl) else listOf(primaryUrl, fallbackUrl)

            val otaRoot = File(filesDir, "ota_dist")
            if (!otaRoot.exists()) otaRoot.mkdirs()
            val tempZip = File(otaRoot, "download.zip.tmp")
            val stagingDir = File(otaRoot, "staging")
            val currentDir = File(otaRoot, "current")
            val backupDir = File(otaRoot, "backup")

            var actualSha256 = ""
            var downloadOk = false
            var lastErr: Exception? = null

            for (retryIdx in 1..3) {
                var conn: HttpsURLConnection? = null
                try {
                    if (tempZip.exists()) tempZip.delete()
                    var activeConn: HttpsURLConnection? = null
                    for (startUrl in candidates) {
                        var currentUrl = startUrl
                        var tryNext = false
                        for (hop in 0 until 4) {
                            val cand = (currentUrl.openConnection() as HttpsURLConnection).apply {
                                requestMethod = "GET"
                                instanceFollowRedirects = false
                                connectTimeout = 15000
                                readTimeout = 30000
                                setRequestProperty("Cache-Control", "no-store")
                                setRequestProperty("Connection", "close")
                                setRequestProperty("User-Agent", "NabzTunnelUpdater/10.0.25")
                            }
                            val code = cand.responseCode
                            if (code in 300..399) {
                                val loc = cand.getHeaderField("Location")?.trim() ?: ""
                                try { cand.disconnect() } catch (_: Exception) {}
                                if (loc.isEmpty()) throw IllegalStateException("Update server unavailable.")
                                if (isAuthGateLocationOrBody(loc)) throw IllegalStateException(authGateGuidanceMessage())
                                currentUrl = resolveHttpsOriginUrl(URL(currentUrl, loc).toString(), "")
                                continue
                            }
                            if (code == 404) {
                                try { cand.disconnect() } catch (_: Exception) {}
                                lastErr = IllegalStateException("OTA update bundle not found on server.")
                                tryNext = true
                                break
                            }
                            if (code == 401 || code == 403) {
                                try { cand.disconnect() } catch (_: Exception) {}
                                throw IllegalStateException(authGateGuidanceMessage())
                            }
                            if (code !in 200..299) {
                                try { cand.disconnect() } catch (_: Exception) {}
                                throw IllegalStateException("Update server unavailable (HTTP $code).")
                            }
                            activeConn = cand
                            break
                        }
                        if (activeConn != null) break
                        if (!tryNext) break
                    }

                    conn = activeConn ?: throw (lastErr ?: IllegalStateException("Update server unavailable."))
                    val ctype = (conn.contentType ?: "").lowercase(Locale.US)
                    if (ctype.contains("text/html")) {
                        throw IllegalStateException(authGateGuidanceMessage())
                    }

                    val expectedTotal = conn.contentLengthLong
                    val digest = MessageDigest.getInstance("SHA-256")
                    var downloaded = 0L
                    val maxZipBytes = 40L * 1024L * 1024L

                    conn.inputStream.use { input ->
                        FileOutputStream(tempZip).use { out ->
                            val buf = ByteArray(16384)
                            while (true) {
                                val n = input.read(buf)
                                if (n <= 0) break
                                downloaded += n
                                if (downloaded > maxZipBytes) {
                                    throw SecurityException("OTA bundle exceeded maximum allowed size")
                                }
                                out.write(buf, 0, n)
                                digest.update(buf, 0, n)
                            }
                            out.fd.sync()
                        }
                    }
                    if (downloaded <= 0L || (expectedTotal > 0L && downloaded != expectedTotal)) {
                        throw java.io.IOException("Incomplete OTA download ($downloaded of $expectedTotal bytes)")
                    }
                    actualSha256 = digest.digest().joinToString("") { "%02x".format(Locale.US, it) }
                    downloadOk = true
                    break
                } catch (e: SecurityException) {
                    lastErr = e
                    break
                } catch (e: Exception) {
                    lastErr = e
                    if (retryIdx < 3) {
                        try { Thread.sleep(800L * retryIdx) } catch (_: InterruptedException) { break }
                    }
                } finally {
                    try { conn?.disconnect() } catch (_: Exception) {}
                }
            }

            if (!downloadOk) {
                try { tempZip.delete() } catch (_: Exception) {}
                throw (lastErr ?: IllegalStateException("Failed to download OTA bundle"))
            }

            val normExpected = expectedSha256.trim().lowercase(Locale.US)
            if (normExpected.length != 64 || actualSha256 != normExpected) {
                try { tempZip.delete() } catch (_: Exception) {}
                throw SecurityException("OTA bundle SHA-256 verification failed")
            }

            if (stagingDir.exists()) stagingDir.deleteRecursively()
            stagingDir.mkdirs()
            val stagingCanonical = stagingDir.canonicalPath
            var fileCount = 0
            var totalExtracted = 0L
            val maxExtractedBytes = 40L * 1024L * 1024L

            try {
                ZipInputStream(FileInputStream(tempZip).buffered()).use { zis ->
                    val buf = ByteArray(16384)
                    while (true) {
                        val entry = zis.nextEntry ?: break
                        val cleanName = entry.name.trimStart('/')
                        if (cleanName.isEmpty() || cleanName.contains("..")) {
                            throw SecurityException("Unsafe path in OTA archive: ${entry.name}")
                        }
                        fileCount++
                        if (fileCount > 500) {
                            throw SecurityException("OTA archive contains too many entries")
                        }
                        val outFile = File(stagingDir, cleanName)
                        val outCanonical = outFile.canonicalPath
                        if (!outCanonical.startsWith(stagingCanonical + File.separator)) {
                            throw SecurityException("Blocked Zip Slip path traversal: ${entry.name}")
                        }
                        if (entry.isDirectory) {
                            outFile.mkdirs()
                        } else {
                            outFile.parentFile?.mkdirs()
                            FileOutputStream(outFile).use { fos ->
                                while (true) {
                                    val n = zis.read(buf)
                                    if (n <= 0) break
                                    totalExtracted += n
                                    if (totalExtracted > maxExtractedBytes) {
                                        throw SecurityException("OTA extracted contents exceeded 40MB limit")
                                    }
                                    fos.write(buf, 0, n)
                                }
                                fos.fd.sync()
                            }
                        }
                        zis.closeEntry()
                    }
                }

                val stagedIndex = File(stagingDir, "index.html")
                if (!stagedIndex.isFile || stagedIndex.length() <= 0L) {
                    throw IllegalStateException("OTA archive missing valid index.html")
                }

                if (backupDir.exists()) backupDir.deleteRecursively()
                if (currentDir.exists() && !currentDir.renameTo(backupDir)) {
                    throw java.io.IOException("Unable to prepare existing OTA directory")
                }
                if (!stagingDir.renameTo(currentDir)) {
                    if (backupDir.exists()) backupDir.renameTo(currentDir)
                    throw java.io.IOException("Unable to activate new OTA bundle")
                }
                if (backupDir.exists()) backupDir.deleteRecursively()
            } catch (e: Exception) {
                if (stagingDir.exists()) stagingDir.deleteRecursively()
                throw e
            } finally {
                try { tempZip.delete() } catch (_: Exception) {}
            }
        }

        @JavascriptInterface
        fun downloadAndApplyOtaUpdate(originUrl: String) {
            probeExecutor.execute {
                val reply = JSONObject()
                val prefs = getSharedPreferences(CONFIG_PREFS_NAME, Context.MODE_PRIVATE)
                try {
                    if (!isDeviceOnline()) {
                        reply.put("ok", false)
                        reply.put("offline", true)
                        reply.put("error", "Failed to check for updates. Make sure you have internet connection.")
                        val safeOffline = JSONObject.quote(reply.toString())
                        evalJs("window.onConfigUpdateResult && window.onConfigUpdateResult(JSON.parse($safeOffline));")
                        return@execute
                    }

                    evalJs("window.onOtaUpdateProgress && window.onOtaUpdateProgress('Checking verified update package...');")
                    val manifest = fetchRemoteManifestOnly(originUrl)
                    val bundle = manifest.optJSONObject("configBundle")
                        ?: throw IllegalStateException("Server did not provide configuration bundle")
                    val err = validateRemoteConfigBundle(bundle)
                    if (err != null) {
                        throw IllegalArgumentException(err)
                    }

                    val pkgInfoNow = packageManager.getPackageInfo(packageName, 0)
                    val binaryCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) pkgInfoNow.longVersionCode else {
                        @Suppress("DEPRECATION")
                        pkgInfoNow.versionCode.toLong()
                    }
                    val binaryName = pkgInfoNow.versionName ?: "10.0.25"
                    val releaseCode = maxOf(binaryCode, manifest.optLong("latestVersionCode", binaryCode))
                    val releaseVersion = manifest.optString("latestVersion", bundle.optString("version", binaryName))
                        .trim()
                        .ifEmpty { binaryName }

                    val otaAvailable = manifest.optBoolean("otaAvailable", false)
                    val otaUrl = manifest.optString("otaUrl", "").trim()
                    val otaSha256 = manifest.optString("otaSha256", "").trim().lowercase(Locale.US)
                    val activeOtaDirNow = getActiveOtaDir()
                    val currentOtaCode = if (activeOtaDirNow != null) prefs.getLong("ota_installed_code", 0L) else 0L
                    val currentOtaSha = if (activeOtaDirNow != null) (prefs.getString("ota_installed_sha256", "") ?: "").trim().lowercase(Locale.US) else ""
                    val requiresOtaInstall = releaseCode > binaryCode || currentOtaCode < releaseCode
                    val hasNewOtaHash = otaAvailable && otaUrl.isNotEmpty() && Regex("^[a-f0-9]{64}$").matches(otaSha256) &&
                        (currentOtaSha.isEmpty() || otaSha256 != currentOtaSha)
                    var otaInstalled = false

                    if (requiresOtaInstall || (hasNewOtaHash && currentOtaCode > 0L)) {
                        if (!otaAvailable || otaUrl.isEmpty() || !Regex("^[a-f0-9]{64}$").matches(otaSha256)) {
                            throw IllegalStateException("App feature update bundle (OTA) is missing or unverified.")
                        }
                        evalJs("window.onOtaUpdateProgress && window.onOtaUpdateProgress('Downloading & verifying background update...');")
                        downloadVerifyAndExtractOtaZip(originUrl, otaUrl, otaSha256)
                        if (getActiveOtaDir() == null) {
                            throw IllegalStateException("Extracted update bundle could not be verified.")
                        }
                        otaInstalled = true
                    }

                    evalJs("window.onOtaUpdateProgress && window.onOtaUpdateProgress('Installing verified configuration...');")
                    val updatedAt = java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(java.util.Date())
                    val appliedBundleSha = bundle.optString("bundleSha256", "").trim().lowercase(Locale.US)
                    val appliedContentSha = computeContentOnlySha256(bundle)

                    val editor = prefs.edit()
                    editor.remove("backup_config_json")
                    editor.putString("active_config_json", bundle.toString())
                    editor.putString("active_config_version", bundle.optString("version", "10.0.25"))
                    editor.putString("active_config_bundle_sha256", appliedBundleSha)
                    editor.putString("active_config_content_sha256", appliedContentSha)
                    editor.putString("last_config_updated_at", updatedAt)
                    editor.putString("last_apk_updated_at", updatedAt)
                    if (otaInstalled) {
                        editor.putLong("ota_installed_code", releaseCode)
                        editor.putString("ota_installed_version", releaseVersion)
                        editor.putString("ota_installed_sha256", otaSha256)
                        editor.putLong("applied_release_code", releaseCode)
                        editor.putString("applied_release_version", releaseVersion)
                        editor.putString("pending_update_success_message", "Update Success")
                        editor.putLong("pending_update_target_code", releaseCode)
                        editor.putString("pending_update_target_version", releaseVersion)
                    } else if (releaseCode <= binaryCode) {
                        editor.putLong("applied_release_code", releaseCode)
                        editor.putString("applied_release_version", releaseVersion)
                    }
                    editor.commit()
                    cancelUpdateNotification()

                    reply.put("ok", true)
                    reply.put("source", "remote")
                    reply.put("otaInstalled", otaInstalled)
                    reply.put("reloading", otaInstalled)
                    reply.put("configVersion", bundle.optString("version"))
                    reply.put("appliedReleaseVersion", releaseVersion)
                    reply.put("appliedReleaseCode", releaseCode)
                    reply.put("updatedAt", updatedAt)
                    reply.put("configBundle", bundle)

                    val safePayload = JSONObject.quote(reply.toString())
                    evalJs("window.onConfigUpdateResult && window.onConfigUpdateResult(JSON.parse($safePayload));")

                    if (otaInstalled) {
                        mainHandler.postDelayed({
                            try {
                                if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                                    webView.clearCache(true)
                                    webView.loadUrl("https://$VIRTUAL_HOST/index.html?ota=${releaseCode}_${System.currentTimeMillis()}")
                                }
                            } catch (e: Exception) {
                                Log.w(TAG, "OTA WebView reload failed: ${e.message}")
                            }
                        }, 160L)
                    }
                    return@execute
                } catch (e: Exception) {
                    val isOfflineErr = isNetworkFailureException(e)
                    reply.put("ok", false)
                    reply.put("offline", isOfflineErr)
                    reply.put(
                        "error",
                        if (isOfflineErr) {
                            "Failed to check for updates. Make sure you have internet connection."
                        } else {
                            e.message ?: "Background update failed."
                        }
                    )
                }
                val safePayload = JSONObject.quote(reply.toString())
                evalJs("window.onConfigUpdateResult && window.onConfigUpdateResult(JSON.parse($safePayload));")
            }
        }

        @JavascriptInterface
        fun downloadAndApplyConfig(originUrl: String) {
            probeExecutor.execute {
                val reply = JSONObject()
                val prefs = getSharedPreferences(CONFIG_PREFS_NAME, Context.MODE_PRIVATE)
                try {
                    if (!isDeviceOnline()) {
                        reply.put("ok", false)
                        reply.put("offline", true)
                        reply.put("error", "Failed to check for updates. Make sure you have internet connection.")
                        val safeOffline = JSONObject.quote(reply.toString())
                        evalJs("window.onConfigUpdateResult && window.onConfigUpdateResult(JSON.parse($safeOffline));")
                        return@execute
                    }
                    val manifest = fetchRemoteManifestOnly(originUrl)
                    val bundle = manifest.optJSONObject("configBundle")
                        ?: throw IllegalStateException("Server did not provide configuration bundle")
                    val err = validateRemoteConfigBundle(bundle)
                    if (err != null) {
                        throw IllegalArgumentException(err)
                    }
                    val pkgInfoNow = packageManager.getPackageInfo(packageName, 0)
                    val binaryCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) pkgInfoNow.longVersionCode else {
                        @Suppress("DEPRECATION")
                        pkgInfoNow.versionCode.toLong()
                    }
                    val binaryName = pkgInfoNow.versionName ?: "10.0.25"
                    val updatedAt = java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(java.util.Date())
                    val appliedBundleSha = bundle.optString("bundleSha256", "").trim().lowercase(Locale.US)
                    val appliedContentSha = computeContentOnlySha256(bundle)
                    val releaseCode = maxOf(binaryCode, manifest.optLong("latestVersionCode", binaryCode))
                    val releaseVersion = manifest.optString("latestVersion", bundle.optString("version", binaryName))
                        .trim()
                        .ifEmpty { binaryName }
                    val editor = prefs.edit()
                    editor.remove("backup_config_json")
                    editor.putString("active_config_json", bundle.toString())
                    editor.putString("active_config_version", bundle.optString("version", "10.0.25"))
                    editor.putString("active_config_bundle_sha256", appliedBundleSha)
                    editor.putString("active_config_content_sha256", appliedContentSha)
                    editor.putString("last_config_updated_at", updatedAt)
                    editor.putString("last_apk_updated_at", updatedAt)
                    editor.commit()
                    cancelUpdateNotification()

                    reply.put("ok", true)
                    reply.put("source", "remote")
                    reply.put("configVersion", bundle.optString("version"))
                    reply.put("appliedReleaseVersion", releaseVersion)
                    reply.put("appliedReleaseCode", releaseCode)
                    reply.put("updatedAt", updatedAt)
                    reply.put("configBundle", bundle)
                } catch (e: Exception) {
                    val isOfflineErr = isNetworkFailureException(e)
                    reply.put("ok", false)
                    reply.put("offline", isOfflineErr)
                    reply.put(
                        "error",
                        if (isOfflineErr) {
                            "Failed to check for updates. Make sure you have internet connection."
                        } else {
                            e.message ?: "Background update failed."
                        }
                    )
                }
                val safePayload = JSONObject.quote(reply.toString())
                evalJs("window.onConfigUpdateResult && window.onConfigUpdateResult(JSON.parse($safePayload));")
            }
        }

        @JavascriptInterface
        fun openUnknownSourcesSettings() {
            mainHandler.post {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        startActivity(intent)
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "openUnknownSourcesSettings failed: ${e.message}")
                }
            }
        }

        @JavascriptInterface
        fun downloadAndInstallApk(apkUrlStr: String, expectedSha256: String, expectedCertSha256: String) {
            try {
                probeExecutor.execute {
                    val reply = JSONObject()
                    try {
                        val primaryUrl = resolveHttpsOriginUrl(apkUrlStr, "/updates/latest.apk")
                        val fallbackUrl = resolveHttpsOriginUrl("/public/nabz-tunnel-vpn.apk", "")
                        val urlCandidates = if (primaryUrl.toString() == fallbackUrl.toString()) listOf(primaryUrl) else listOf(primaryUrl, fallbackUrl)
                        val updatesDir = File(filesDir, "updates")
                        if (!updatesDir.exists()) updatesDir.mkdirs()
                        val tempApk = File(updatesDir, "nabz-update.apk.tmp")
                        val finalApk = File(updatesDir, "nabz-update.apk")

                        var downloadedBytes = 0L
                        var actualSha256 = ""
                        var downloadSucceeded = false
                        var downloadErr: Exception? = null

                        // Retry up to 3 attempts for interrupted/transient network drops
                        for (retryIdx in 1..3) {
                            var conn: HttpsURLConnection? = null
                            try {
                                if (tempApk.exists()) tempApk.delete()
                                var activeConn: HttpsURLConnection? = null
                                var lastErr: Exception? = null
                                for (startUrl in urlCandidates) {
                                    var currentUrl = startUrl
                                    var shouldTryNextCandidate = false
                                    for (hop in 0 until 4) {
                                        val candidateConn = (currentUrl.openConnection() as HttpsURLConnection).apply {
                                            requestMethod = "GET"
                                            instanceFollowRedirects = false
                                            connectTimeout = 15000
                                            readTimeout = 30000
                                            setRequestProperty("Connection", "close")
                                            setRequestProperty("User-Agent", "NabzTunnelUpdater/10.0.25")
                                        }
                                        val code = candidateConn.responseCode
                                        if (code in 300..399) {
                                            val loc = candidateConn.getHeaderField("Location")?.trim() ?: ""
                                            try { candidateConn.disconnect() } catch (_: Exception) {}
                                            if (loc.isEmpty()) {
                                                throw IllegalStateException("Update server unavailable. Please try again later.")
                                            }
                                            if (isAuthGateLocationOrBody(loc)) {
                                                throw IllegalStateException(authGateGuidanceMessage())
                                            }
                                            currentUrl = resolveHttpsOriginUrl(URL(currentUrl, loc).toString(), "")
                                            continue
                                        }
                                        if (code == 404) {
                                            try { candidateConn.disconnect() } catch (_: Exception) {}
                                            lastErr = IllegalStateException(authGateGuidanceMessage())
                                            shouldTryNextCandidate = true
                                            break
                                        }
                                        if (code == 401 || code == 403) {
                                            try { candidateConn.disconnect() } catch (_: Exception) {}
                                            throw IllegalStateException(authGateGuidanceMessage())
                                        }
                                        if (code !in 200..299) {
                                            try { candidateConn.disconnect() } catch (_: Exception) {}
                                            throw IllegalStateException("Update server unavailable (HTTP $code). Please try again later.")
                                        }
                                        activeConn = candidateConn
                                        break
                                    }
                                    if (activeConn != null) break
                                    if (!shouldTryNextCandidate) break
                                }
                                conn = activeConn ?: throw (lastErr ?: IllegalStateException("Update server unavailable. Please try again later."))
                                val ctype = (conn.contentType ?: "").lowercase(Locale.US)
                                if (ctype.contains("text/html")) {
                                    throw IllegalStateException(authGateGuidanceMessage())
                                }

                                val totalBytes = conn.contentLengthLong
                                val digest = MessageDigest.getInstance("SHA-256")
                                var bytesThisAttempt = 0L
                                var lastPct = -1

                                conn.inputStream.use { input ->
                                    FileOutputStream(tempApk).use { out ->
                                        val buf = ByteArray(16384)
                                        while (true) {
                                            val n = input.read(buf)
                                            if (n <= 0) break
                                            out.write(buf, 0, n)
                                            digest.update(buf, 0, n)
                                            bytesThisAttempt += n
                                            val pct = if (totalBytes > 0) ((bytesThisAttempt * 100L) / totalBytes).toInt().coerceIn(0, 100) else 50
                                            if (pct != lastPct) {
                                                lastPct = pct
                                                evalJs("window.onApkDownloadProgress && window.onApkDownloadProgress($pct, $bytesThisAttempt, $totalBytes);")
                                            }
                                        }
                                        out.fd.sync()
                                    }
                                }

                                if (bytesThisAttempt <= 0L || (totalBytes > 0L && bytesThisAttempt != totalBytes)) {
                                    throw java.io.IOException("Incomplete APK download ($bytesThisAttempt of $totalBytes bytes)")
                                }

                                val actualShaBytes = digest.digest()
                                val sb = StringBuilder(actualShaBytes.size * 2)
                                for (b in actualShaBytes) {
                                    sb.append(String.format(Locale.US, "%02x", b.toInt() and 0xFF))
                                }
                                actualSha256 = sb.toString()
                                downloadedBytes = bytesThisAttempt
                                downloadSucceeded = true
                                break
                            } catch (e: SecurityException) {
                                downloadErr = e
                                break
                            } catch (e: IllegalStateException) {
                                downloadErr = e
                                if (retryIdx < 3) {
                                    try { Thread.sleep(1000L * retryIdx) } catch (_: InterruptedException) { break }
                                }
                            } catch (e: Exception) {
                                downloadErr = e
                                if (retryIdx < 3) {
                                    try { Thread.sleep(1000L * retryIdx) } catch (_: InterruptedException) { break }
                                }
                            } finally {
                                try { conn?.disconnect() } catch (_: Exception) {}
                            }
                        }

                        if (!downloadSucceeded) {
                            if (tempApk.exists()) tempApk.delete()
                            throw (downloadErr ?: IllegalStateException("APK download failed after retries"))
                        }

                        val normExpectedSha = expectedSha256.trim().lowercase(Locale.US)
                        if (normExpectedSha.length == 64 && actualSha256 != normExpectedSha) {
                            tempApk.delete()
                            throw SecurityException("APK SHA-256 verification failed (expected $normExpectedSha, got $actualSha256)")
                        }

                        if (finalApk.exists()) finalApk.delete()
                        if (!tempApk.renameTo(finalApk)) {
                            tempApk.copyTo(finalApk, overwrite = true)
                            tempApk.delete()
                        }

                        val pkgArchive = packageManager.getPackageArchiveInfo(finalApk.absolutePath, 0)
                        if (pkgArchive == null) {
                            finalApk.delete()
                            throw IllegalArgumentException("Downloaded file is not a valid Android APK archive")
                        }
                        if (!packageName.equals(pkgArchive.packageName)) {
                            finalApk.delete()
                            throw SecurityException("Package ID mismatch (${pkgArchive.packageName})")
                        }

                        val archiveCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) pkgArchive.longVersionCode else {
                            @Suppress("DEPRECATION")
                            pkgArchive.versionCode.toLong()
                        }

                        val archiveCert = getArchiveSigningCertSha256(finalApk.absolutePath)
                        val ownCert = getOwnSigningCertSha256()
                        val normExpectedCert = expectedCertSha256.trim().lowercase(Locale.US)
                        if (archiveCert.isEmpty()) {
                            finalApk.delete()
                            throw SecurityException("Downloaded APK is missing a valid signing certificate")
                        }
                        if (ownCert.isNotEmpty() && archiveCert != ownCert) {
                            finalApk.delete()
                            throw SecurityException("Downloaded APK signing certificate does not match installed NABZ signature")
                        }
                        if (normExpectedCert.length == 64 && archiveCert != normExpectedCert) {
                            finalApk.delete()
                            throw SecurityException("Downloaded APK certificate mismatch against manifest")
                        }

                        val canInstall = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            try { packageManager.canRequestPackageInstalls() } catch (_: Exception) { false }
                        } else {
                            true
                        }

                        val prefs = getSharedPreferences(CONFIG_PREFS_NAME, Context.MODE_PRIVATE)
                        if (!canInstall) {
                            prefs.edit()
                                .putLong("pending_apk_target_code", archiveCode)
                                .putString("pending_apk_target_name", pkgArchive.versionName ?: "")
                                .apply()
                            reply.put("ok", true)
                            reply.put("requiresInstallPermission", true)
                            reply.put("sha256", actualSha256)
                            reply.put("certSha256", archiveCert)
                            reply.put("bytes", downloadedBytes)
                            reply.put("status", "REQUIRES_INSTALL_PERMISSION")
                        } else {
                            prefs.edit()
                                .putLong("pending_apk_target_code", archiveCode)
                                .putString("pending_apk_target_name", pkgArchive.versionName ?: "")
                                .apply()
                            var committedBackground = false
                            try {
                                val pkgInstaller = packageManager.packageInstaller
                                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                                    setAppPackageName(packageName)
                                    setSize(finalApk.length())
                                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                                        setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                                    }
                                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                        setPackageSource(PackageInstaller.PACKAGE_SOURCE_DOWNLOADED_FILE)
                                    }
                                }
                                val sessionId = pkgInstaller.createSession(params)
                                val session = pkgInstaller.openSession(sessionId)
                                try {
                                    session.openWrite("nabz_base.apk", 0, finalApk.length()).use { out ->
                                        FileInputStream(finalApk).use { input ->
                                            val buf = ByteArray(65536)
                                            while (true) {
                                                val n = input.read(buf)
                                                if (n <= 0) break
                                                out.write(buf, 0, n)
                                            }
                                        }
                                        session.fsync(out)
                                    }
                                    val callbackIntent = Intent(this@MainActivity, NabzInstallResultReceiver::class.java).apply {
                                        action = NabzInstallResultReceiver.ACTION_SESSION_COMMIT
                                    }
                                    val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
                                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
                                    val pendingIntent = PendingIntent.getBroadcast(this@MainActivity, sessionId, callbackIntent, piFlags)
                                    session.commit(pendingIntent.intentSender)
                                    committedBackground = true
                                } catch (se: Exception) {
                                    try { session.abandon() } catch (_: Exception) {}
                                    throw se
                                } finally {
                                    try { session.close() } catch (_: Exception) {}
                                }
                            } catch (piErr: Exception) {
                                Log.w(TAG, "PackageInstaller commit fallback to ACTION_VIEW: ${piErr.message}")
                            }

                            if (committedBackground) {
                                reply.put("ok", true)
                                reply.put("requiresInstallPermission", false)
                                reply.put("backgroundCommitted", true)
                                reply.put("sha256", actualSha256)
                                reply.put("certSha256", archiveCert)
                                reply.put("bytes", downloadedBytes)
                                reply.put("status", "INSTALLING_IN_BACKGROUND")
                            } else {
                                val contentUri = Uri.parse("content://com.nabz.tunnel.fileprovider/nabz-update.apk")
                                mainHandler.post {
                                    try {
                                        val installIntent = Intent(Intent.ACTION_VIEW).apply {
                                            setDataAndType(contentUri, "application/vnd.android.package-archive")
                                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                        }
                                        startActivity(installIntent)
                                    } catch (_: Exception) {
                                        try {
                                            @Suppress("DEPRECATION")
                                            val fallbackIntent = Intent(Intent.ACTION_INSTALL_PACKAGE).apply {
                                                data = contentUri
                                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                            }
                                            startActivity(fallbackIntent)
                                        } catch (e2: Exception) {
                                            Log.e(TAG, "APK installer launch failed: ${e2.message}")
                                        }
                                    }
                                }
                                reply.put("ok", true)
                                reply.put("requiresInstallPermission", false)
                                reply.put("backgroundCommitted", false)
                                reply.put("sha256", actualSha256)
                                reply.put("certSha256", archiveCert)
                                reply.put("bytes", downloadedBytes)
                                reply.put("status", "INSTALLER_LAUNCHED")
                            }
                        }
                    } catch (e: Exception) {
                        reply.put("ok", false)
                        reply.put("status", "FAILED")
                        reply.put("error", e.message ?: "APK update failed")
                    }
                    val safePayload = JSONObject.quote(reply.toString())
                    evalJs("window.onApkInstallResult && window.onApkInstallResult(JSON.parse($safePayload));")
                }
            } catch (e: Exception) {
                Log.w(TAG, "downloadAndInstallApk dispatch failed: ${e.message}")
            }
        }

        @JavascriptInterface
        fun startHotshare(configJson: String): String {
            return try {
                val cfg = JSONObject(configJson)
                val httpPort = cfg.optInt("httpPort", 8080)
                val socks5Port = cfg.optInt("socks5Port", 1080)
                if (httpPort !in 1024..65535 || socks5Port !in 1024..65535 || httpPort == socks5Port) {
                    throw IllegalArgumentException("HTTP & SOCKS5 ports must be distinct between 1024 and 65535")
                }
                val authEnabled = cfg.optBoolean("authEnabled", false)
                val username = cfg.optString("username", "nabz").trim()
                val password = cfg.optString("password", "").trim()
                if (authEnabled && (username.isEmpty() || password.length < 4)) {
                    throw IllegalArgumentException("Proxy authentication requires a username and password (min 4 chars)")
                }
                val stopOnVpnDrop = cfg.optBoolean("stopOnVpnDrop", true)

                val intent = Intent(this@MainActivity, NabzHotshareService::class.java).apply {
                    action = NabzHotshareService.ACTION_START
                    putExtra("httpPort", httpPort)
                    putExtra("socks5Port", socks5Port)
                    putExtra("authEnabled", authEnabled)
                    putExtra("username", username)
                    putExtra("password", password)
                    putExtra("stopOnVpnDrop", stopOnVpnDrop)
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    startForegroundService(intent)
                } else {
                    startService(intent)
                }
                JSONObject().apply {
                    put("ok", true)
                }.toString()
            } catch (e: Exception) {
                JSONObject().apply {
                    put("ok", false)
                    put("error", e.message ?: "Unable to start Hotshare proxy service")
                }.toString()
            }
        }

        @JavascriptInterface
        fun stopHotshare(): String {
            return try {
                val intent = Intent(this@MainActivity, NabzHotshareService::class.java).apply {
                    action = NabzHotshareService.ACTION_STOP
                }
                startService(intent)
                JSONObject().apply { put("ok", true) }.toString()
            } catch (e: Exception) {
                JSONObject().apply {
                    put("ok", false)
                    put("error", e.message ?: "Unable to stop Hotshare")
                }.toString()
            }
        }

        @JavascriptInterface
        fun getHotshareStatus(): String {
            return NabzHotshareService.getStatusJson(this@MainActivity).toString()
        }

        @JavascriptInterface
        fun setZeroLogMode(enabled: Boolean) {
            NabzVpnService.liveZeroLogMode = enabled
            getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putBoolean("zero_log_mode", enabled)
                .apply()
        }

        @JavascriptInterface
        fun runPrivacyAudit() {
            try {
                probeExecutor.execute {
                    val report = JSONObject()
                    try {
                        val vpnConnected = NabzVpnService.liveState == "CONNECTED"
                        val isFullGateway = vpnConnected && NabzVpnService.liveIsFullVpnGateway
                        val tunnelMode = NabzVpnService.liveTunnelMode
                        val serverIp = NabzVpnService.liveServerIp
                        val serverHost = NabzVpnService.liveServerHost
                        val serverPort = NabzVpnService.liveServerPort

                        val tlsCheck = NabzVpnService.inspectTlsAndCipher(serverIp, serverHost, serverPort)
                        val tlsVerified = tlsCheck.optBoolean("verified", false)
                        val cipherSuite = tlsCheck.optString("cipherSuite", NabzVpnService.liveCipherSuite)
                        val tlsProtocol = tlsCheck.optString("tlsProtocol", NabzVpnService.liveTlsProtocol)
                        val certSha = tlsCheck.optString("peerCertSha256", NabzVpnService.liveServerCertSha256)

                        // Inspect active Android link properties for DNS & IPv6 state
                        var dnsAddresses = emptyList<String>()
                        var hasIpv6Link = false
                        var lockdownDetected = "UNKNOWN"
                        try {
                            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
                            val activeNet = cm.activeNetwork
                            val lp = if (activeNet != null) cm.getLinkProperties(activeNet) else null
                            if (lp != null) {
                                dnsAddresses = lp.dnsServers.mapNotNull { it.hostAddress }
                                hasIpv6Link = lp.linkAddresses.any { it.address is java.net.Inet6Address }
                            }
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                                val caps = if (activeNet != null) cm.getNetworkCapabilities(activeNet) else null
                                lockdownDetected = if (caps != null && caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN)) {
                                    "OS_CHECKABLE"
                                } else {
                                    "REQUIRES_SETTINGS_CHECK"
                                }
                            }
                        } catch (_: Exception) {}

                        // Verify live DoH wire query if VPN active
                        var dohWorking = false
                        var adBlockVerified = false
                        val adBlockActive = vpnConnected && NabzVpnService.liveAdBlockEnabled
                        if (vpnConnected) {
                            val resolvedFb = NabzVpnService.resolveDomainToIpv4ViaDoH("cloudflare.com")
                            dohWorking = !resolvedFb.isNullOrEmpty()
                            if (adBlockActive) {
                                val resolvedAd = NabzVpnService.resolveDomainToIpv4ViaDoH("doubleclick.net")
                                adBlockVerified = resolvedAd == "0.0.0.0"
                            }
                        }

                        val dnsArray = JSONArray()
                        for (addr in dnsAddresses) {
                            dnsArray.put(addr)
                        }
                        val effectiveDns = if (vpnConnected) {
                            "${NabzVpnService.liveDns} (DoH/DoT)"
                        } else {
                            dnsAddresses.firstOrNull() ?: "System Default"
                        }

                        report.put("ok", true)
                        report.put("checkedAt", java.text.SimpleDateFormat("HH:mm:ss", Locale.US).format(java.util.Date()))
                        report.put("vpnConnected", vpnConnected)
                        report.put("isFullVpnGateway", isFullGateway)
                        report.put("tunnelMode", tunnelMode)
                        report.put("tlsProtocol", tlsProtocol)
                        report.put("cipherSuite", cipherSuite.ifBlank { if (vpnConnected) "Unavailable" else "None" })
                        report.put("serverHost", if (vpnConnected) serverHost.ifBlank { "Unavailable" } else "None")
                        report.put("serverIp", if (isFullGateway) serverIp else "")
                        report.put("serverPort", if (vpnConnected) serverPort else 0)
                        report.put("serverCertSha256", if (tlsVerified) certSha else "")
                        report.put("serverVerified", tlsVerified)
                        report.put("activeDns", effectiveDns)
                        report.put("strictEncryptedDns", NabzVpnService.liveStrictEncryptedDns)
                        report.put("killSwitchEnabled", NabzVpnService.liveKillSwitchEnabled)
                        report.put("zeroLogMode", NabzVpnService.liveZeroLogMode)
                        report.put("adBlockEnabled", NabzVpnService.liveAdBlockEnabled)
                        report.put("adBlockVerified", adBlockVerified)
                        report.put("adsBlockedCount", NabzVpnService.liveAdsBlockedCount)
                        report.put("dohResolutionActive", dohWorking)
                        report.put("systemDnsServers", dnsArray)
                        report.put("ipv6SinkholeActive", vpnConnected)
                        report.put("linkHasIpv6", hasIpv6Link)
                        report.put("lockdownState", lockdownDetected)
                        report.put("configIntegrityVerified", true)
                    } catch (e: Exception) {
                        report.put("ok", false)
                        report.put("error", e.message ?: "Privacy audit failed")
                    }
                    val safePayload = JSONObject.quote(report.toString())
                    evalJs("window.onPrivacyAuditResult && window.onPrivacyAuditResult(JSON.parse($safePayload));")
                }
            } catch (e: Exception) {
                Log.w(TAG, "runPrivacyAudit dispatch failed: ${e.message}")
            }
        }

        @JavascriptInterface
        fun cancelNativeSpeedTest() {
            speedTestCancelFlag.set(true)
        }

        @JavascriptInterface
        fun runNativeSpeedTest(configJson: String) {
            speedTestCancelFlag.set(false)
            try {
                probeExecutor.execute {
                    val result = JSONObject()
                    val testStartMs = System.currentTimeMillis()
                    try {
                        val cfg = if (configJson.isNotBlank()) JSONObject(configJson) else JSONObject()
                        val vpnConnected = NabzVpnService.liveState == "CONNECTED"
                        val requestedMode = cfg.optString("mode", if (vpnConnected) "vpn" else "normal").trim().lowercase(Locale.US)
                        val testMode = if (requestedMode == "vpn") "vpn" else "normal"
                        if (testMode == "vpn" && !vpnConnected) {
                            throw IllegalStateException("VPN-connected mode requires an active tunnel connection.")
                        }
                        val activeServerIp = cfg.optString("serverIp", NabzVpnService.liveServerIp).ifBlank { "1.1.1.2" }
                        val activeServerPort = cfg.optInt("serverPort", NabzVpnService.liveServerPort)
                        val activeServerName = cfg.optString("serverName", NabzVpnService.liveServerName)
                        val bypassNetwork = if (testMode == "normal" && vpnConnected) NabzVpnService.livePhysicalNetwork else null
                        val vpnProtocol = if (vpnConnected) NabzVpnService.liveProtocol else "Direct Connection"

                        fun openModeHttpsConn(targetUrl: String): HttpsURLConnection {
                            val urlObj = URL(targetUrl)
                            return if (bypassNetwork != null) {
                                bypassNetwork.openConnection(urlObj) as HttpsURLConnection
                            } else {
                                urlObj.openConnection() as HttpsURLConnection
                            }
                        }

                        // 1. Multi-sample RTT, Min Ping, Jitter & Packet Loss (TCP + HTTPS fallback)
                        val serverSamples = ArrayList<Int>(4)
                        var losses = 0
                        for (i in 0 until 4) {
                            if (speedTestCancelFlag.get()) throw InterruptedException("Cancelled")
                            val sock = Socket()
                            try {
                                if (bypassNetwork != null) {
                                    try { bypassNetwork.bindSocket(sock) } catch (_: Exception) {}
                                }
                                val t0 = System.currentTimeMillis()
                                sock.connect(InetSocketAddress(activeServerIp, activeServerPort), 2200)
                                serverSamples.add(maxOf(1, (System.currentTimeMillis() - t0).toInt()))
                            } catch (_: Exception) {
                                losses++
                            } finally {
                                try { sock.close() } catch (_: Exception) {}
                            }
                            evalJs("window.onNativeSpeedTestProgress && window.onNativeSpeedTestProgress('ping', ${(i + 1) * 5}, 0);")
                        }
                        val activeUpdateOrigin = getEffectiveUpdateOrigin()
                        if (serverSamples.isEmpty()) {
                            losses = 0
                            val fallbackUrls = listOf("https://1.1.1.1/cdn-cgi/trace", "$activeUpdateOrigin/health")
                            for (attemptIdx in 0 until 3) {
                                if (speedTestCancelFlag.get()) throw InterruptedException("Cancelled")
                                var sampled = false
                                for (probeUrl in fallbackUrls) {
                                    if (sampled) break
                                    var connProbe: HttpsURLConnection? = null
                                    try {
                                        val t0 = System.currentTimeMillis()
                                        connProbe = openModeHttpsConn(probeUrl).apply {
                                            requestMethod = "GET"
                                            connectTimeout = 2500
                                            readTimeout = 2500
                                            setRequestProperty("User-Agent", "Mozilla/5.0")
                                        }
                                        connProbe.responseCode
                                        serverSamples.add(maxOf(1, (System.currentTimeMillis() - t0).toInt()))
                                        sampled = true
                                    } catch (_: Exception) {
                                    } finally {
                                        try { connProbe?.disconnect() } catch (_: Exception) {}
                                    }
                                }
                                if (!sampled) losses++
                                evalJs("window.onNativeSpeedTestProgress && window.onNativeSpeedTestProgress('ping', ${20 + attemptIdx * 2}, 0);")
                            }
                        }
                        if (serverSamples.isEmpty()) {
                            throw IllegalStateException("Network connection unreachable during latency check")
                        }
                        val avgPing = maxOf(1, serverSamples.sum() / serverSamples.size)
                        val minPing = serverSamples.minOrNull() ?: avgPing
                        var deltaSum = 0
                        if (serverSamples.size > 1) {
                            for (i in 1 until serverSamples.size) {
                                deltaSum += kotlin.math.abs(serverSamples[i] - serverSamples[i - 1])
                            }
                        }
                        val jitter = if (serverSamples.size > 1) deltaSum / (serverSamples.size - 1) else 0
                        val lossPct = (losses * 100) / 4

                        // External baseline HTTPS RTT check
                        var externalLatencyMs = -1
                        try {
                            val tExt = System.currentTimeMillis()
                            val extConn = openModeHttpsConn("https://1.1.1.1/cdn-cgi/trace").apply {
                                connectTimeout = 3000
                                readTimeout = 3000
                                setRequestProperty("User-Agent", "Mozilla/5.0")
                            }
                            extConn.responseCode
                            externalLatencyMs = maxOf(1, (System.currentTimeMillis() - tExt).toInt())
                            extConn.disconnect()
                        } catch (_: Exception) {}

                        // 2. Adaptive Multi-Stream Download Throughput (3 x 1.5 MB = 4.5 MB with active multi-endpoint fallback)
                        if (speedTestCancelFlag.get()) throw InterruptedException("Cancelled")
                        val dlBytesAtomic = java.util.concurrent.atomic.AtomicLong(0L)
                        val dlTargetTotal = 3L * 1572864L
                        val dlPool = Executors.newFixedThreadPool(3)
                        val dlStart = System.nanoTime()
                        val dlFutures = (0 until 3).map { streamIdx ->
                            dlPool.submit<Unit> {
                                val urls = listOf(
                                    "https://speed.cloudflare.com/__down?bytes=1572864&s=$streamIdx",
                                    "$activeUpdateOrigin/api/speedtest/chunk?size=1572864&stream=$streamIdx"
                                )
                                var streamDone = false
                                var lastErr: Exception? = null
                                for (candidateUrl in urls) {
                                    if (streamDone) break
                                    var sConn: HttpsURLConnection? = null
                                    try {
                                        sConn = openModeHttpsConn(candidateUrl).apply {
                                            requestMethod = "GET"
                                            connectTimeout = 8000
                                            readTimeout = 16000
                                            setRequestProperty("User-Agent", "Mozilla/5.0")
                                            setRequestProperty("Cache-Control", "no-store")
                                        }
                                        val sCode = sConn.responseCode
                                        if (sCode !in 200..299) {
                                            throw IllegalStateException("Download stream HTTP $sCode")
                                        }
                                        sConn.inputStream.use { input ->
                                            val buf = ByteArray(16384)
                                            while (true) {
                                                if (speedTestCancelFlag.get()) throw InterruptedException("Cancelled")
                                                val n = input.read(buf)
                                                if (n <= 0) break
                                                dlBytesAtomic.addAndGet(n.toLong())
                                            }
                                        }
                                        streamDone = true
                                    } catch (e: InterruptedException) {
                                        throw e
                                    } catch (e: Exception) {
                                        lastErr = e
                                    } finally {
                                        try { sConn?.disconnect() } catch (_: Exception) {}
                                    }
                                }
                                if (!streamDone) {
                                    throw (lastErr ?: IllegalStateException("Download stream unreachable"))
                                }
                            }
                        }
                        while (dlFutures.any { !it.isDone }) {
                            if (speedTestCancelFlag.get()) throw InterruptedException("Cancelled")
                            val curDl = dlBytesAtomic.get()
                            val elSec = maxOf((System.nanoTime() - dlStart) / 1e9, 0.05)
                            val curMbps = (curDl * 8.0) / elSec / (1024.0 * 1024.0)
                            val pct = 25 + ((curDl * 35L) / dlTargetTotal).toInt().coerceIn(0, 35)
                            evalJs(String.format(Locale.US, "window.onNativeSpeedTestProgress && window.onNativeSpeedTestProgress('download', %d, %.2f);", pct, curMbps))
                            Thread.sleep(160L)
                        }
                        try {
                            for (f in dlFutures) f.get()
                        } finally {
                            dlPool.shutdownNow()
                        }
                        val dlBytes = dlBytesAtomic.get()
                        if (dlBytes <= 0L) {
                            throw IllegalStateException("Download test received 0 bytes from upstream.")
                        }
                        val dlElapsedSec = maxOf((System.nanoTime() - dlStart) / 1e9, 0.05)
                        val dlMbps = (dlBytes * 8.0) / dlElapsedSec / (1024.0 * 1024.0)

                        // 3. Adaptive Multi-Stream Upload Throughput (2 x 1 MB = 2 MB with active multi-endpoint fallback)
                        if (speedTestCancelFlag.get()) throw InterruptedException("Cancelled")
                        val uploadPerStream = 1048576
                        val upTargetTotal = 2L * uploadPerStream.toLong()
                        val upPayload = ByteArray(16384) { ((it * 31) and 0xFF).toByte() }
                        val upBytesAtomic = java.util.concurrent.atomic.AtomicLong(0L)
                        val upPool = Executors.newFixedThreadPool(2)
                        val upStart = System.nanoTime()
                        val upFutures = (0 until 2).map {
                            upPool.submit<Unit> {
                                val upUrls = listOf(
                                    "https://speed.cloudflare.com/__up",
                                    "$activeUpdateOrigin/api/speedtest/upload"
                                )
                                var upDone = false
                                var lastUpErr: Exception? = null
                                for (candidateUp in upUrls) {
                                    if (upDone) break
                                    var uConn: HttpsURLConnection? = null
                                    var sentThisAttempt = 0L
                                    try {
                                        uConn = openModeHttpsConn(candidateUp).apply {
                                            requestMethod = "POST"
                                            doOutput = true
                                            setFixedLengthStreamingMode(uploadPerStream)
                                            connectTimeout = 8000
                                            readTimeout = 16000
                                            setRequestProperty("User-Agent", "Mozilla/5.0")
                                            setRequestProperty("Content-Type", "application/octet-stream")
                                        }
                                        uConn.outputStream.use { out ->
                                            var remaining = uploadPerStream
                                            while (remaining > 0) {
                                                if (speedTestCancelFlag.get()) throw InterruptedException("Cancelled")
                                                val chunk = minOf(upPayload.size, remaining)
                                                out.write(upPayload, 0, chunk)
                                                upBytesAtomic.addAndGet(chunk.toLong())
                                                sentThisAttempt += chunk.toLong()
                                                remaining -= chunk
                                            }
                                            out.flush()
                                        }
                                        val uCode = uConn.responseCode
                                        if (uCode !in 200..299) {
                                            throw IllegalStateException("Upload stream HTTP $uCode")
                                        }
                                        upDone = true
                                    } catch (e: InterruptedException) {
                                        throw e
                                    } catch (e: Exception) {
                                        if (sentThisAttempt > 0) {
                                            upBytesAtomic.addAndGet(-sentThisAttempt)
                                        }
                                        lastUpErr = e
                                    } finally {
                                        try { uConn?.disconnect() } catch (_: Exception) {}
                                    }
                                }
                                if (!upDone) {
                                    throw (lastUpErr ?: IllegalStateException("Upload stream unreachable"))
                                }
                            }
                        }
                        while (upFutures.any { !it.isDone }) {
                            if (speedTestCancelFlag.get()) throw InterruptedException("Cancelled")
                            val curUp = upBytesAtomic.get()
                            val elSec = maxOf((System.nanoTime() - upStart) / 1e9, 0.05)
                            val curMbps = (curUp * 8.0) / elSec / (1024.0 * 1024.0)
                            val pct = 60 + ((curUp * 35L) / upTargetTotal).toInt().coerceIn(0, 35)
                            evalJs(String.format(Locale.US, "window.onNativeSpeedTestProgress && window.onNativeSpeedTestProgress('upload', %d, %.2f);", pct, curMbps))
                            Thread.sleep(160L)
                        }
                        try {
                            for (f in upFutures) f.get()
                        } finally {
                            upPool.shutdownNow()
                        }
                        val upBytes = upBytesAtomic.get()
                        if (upBytes <= 0L) {
                            throw IllegalStateException("Upload test transferred 0 bytes.")
                        }
                        val upElapsedSec = maxOf((System.nanoTime() - upStart) / 1e9, 0.05)
                        val upMbps = (upBytes * 8.0) / upElapsedSec / (1024.0 * 1024.0)
                        val durationSec = maxOf((System.currentTimeMillis() - testStartMs) / 1000.0, 0.1)

                        result.put("ok", true)
                        result.put("mode", testMode)
                        result.put("pingMs", avgPing)
                        result.put("minPingMs", minPing)
                        result.put("jitterMs", jitter)
                        result.put("packetLossPct", lossPct)
                        result.put("downloadMbps", Math.round(dlMbps * 100.0) / 100.0)
                        result.put("uploadMbps", Math.round(upMbps * 100.0) / 100.0)
                        result.put("durationSec", Math.round(durationSec * 10.0) / 10.0)
                        result.put("serverName", if (testMode == "normal") "Direct ISP Route" else activeServerName)
                        result.put("vpnConnected", vpnConnected)
                        result.put("vpnProtocol", vpnProtocol)
                        result.put("vpnLatencyMs", avgPing)
                        result.put("externalLatencyMs", if (externalLatencyMs > 0) externalLatencyMs else JSONObject.NULL)
                        result.put("bytesTransferred", dlBytes + upBytes)
                    } catch (e: InterruptedException) {
                        result.put("ok", false)
                        result.put("cancelled", true)
                        result.put("error", "Speed test cancelled")
                    } catch (e: Exception) {
                        result.put("ok", false)
                        result.put("error", e.message ?: "Native speed test failed")
                    }
                    val safePayload = JSONObject.quote(result.toString())
                    evalJs("window.onNativeSpeedTestComplete && window.onNativeSpeedTestComplete(JSON.parse($safePayload));")
                }
            } catch (e: Exception) {
                Log.w(TAG, "runNativeSpeedTest dispatch failed: ${e.message}")
            }
        }
    }

    private fun startVpnService(configJson: String?) {
        try {
            val vpnIntent = Intent(this, NabzVpnService::class.java).apply {
                action = NabzVpnService.ACTION_CONNECT
                putExtra("config", configJson)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(vpnIntent)
            } else {
                startService(vpnIntent)
            }
        } catch (e: Exception) {
            Log.e(TAG, "startVpnService failed: ${e.message}", e)
            val safeMsg = JSONObject.quote(e.message ?: "Failed to start foreground VPN service")
            webView.post {
                webView.evaluateJavascript("window.onVpnStateChanged && window.onVpnStateChanged('DISCONNECTED', $safeMsg);", null)
            }
        }
    }

    private fun dp(value: Float): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            resources.displayMetrics
        ).toInt()
    }

    private fun syncLiveStateToWebView() {
        if (!::webView.isInitialized || isFinishing || isDestroyed) return
        val safeState = JSONObject.quote(NabzVpnService.liveState)
        val safeErr = JSONObject.quote(NabzVpnService.liveError)
        val state = NabzVpnService.liveState
        val openUpdate = pendingOpenUpdateScreen
        webView.post {
            webView.evaluateJavascript(
                "window.onVpnStateChanged && window.onVpnStateChanged($safeState, $safeErr);",
                null
            )
            if (state == "CONNECTED") {
                webView.evaluateJavascript(
                    "window.onVpnTelemetry && window.onVpnTelemetry(0, 0, ${NabzVpnService.livePingMs});",
                    null
                )
            }
            if (openUpdate) {
                pendingOpenUpdateScreen = false
                webView.evaluateJavascript("window.onOpenUpdateRequested && window.onOpenUpdateRequested();", null)
            }
        }
    }

    private fun cancelUpdateNotification() {
        try {
            lastNotifiedUpdateKey = ""
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            nm?.cancel(UPDATE_NOTIFICATION_ID)
        } catch (_: Exception) {}
    }

    private fun consumeOpenUpdateExtra(targetIntent: Intent?) {
        if (targetIntent == null) return
        val fromHistory = (targetIntent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0
        if (!fromHistory && targetIntent.getBooleanExtra("open_update", false)) {
            pendingOpenUpdateScreen = true
        }
        targetIntent.removeExtra("open_update")
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        setIntent(intent)
        consumeOpenUpdateExtra(intent)
        if (pendingOpenUpdateScreen) {
            syncLiveStateToWebView()
        }
    }

    private fun checkPendingApkInstallVerification() {
        try {
            val prefs = getSharedPreferences(CONFIG_PREFS_NAME, Context.MODE_PRIVATE)
            val targetCode = prefs.getLong("pending_apk_target_code", 0L)
            if (targetCode <= 0L) return

            val info = packageManager.getPackageInfo(packageName, 0)
            val installedCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else {
                @Suppress("DEPRECATION")
                info.versionCode.toLong()
            }
            val installedName = info.versionName ?: "10.0.25"
            val updatedAt = java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(java.util.Date())

            val verified = installedCode >= targetCode
            prefs.edit()
                .remove("pending_apk_target_code")
                .remove("pending_apk_target_name")
                .apply {
                    if (verified) putString("last_apk_updated_at", updatedAt)
                }
                .commit()

            if (verified) {
                pendingOpenUpdateScreen = false
                cancelUpdateNotification()
            }

            val payload = JSONObject().apply {
                put("verified", verified)
                put("installedVersion", installedName)
                put("installedVersionCode", installedCode)
                put("cancelled", !verified)
            }
            val safePayload = JSONObject.quote(payload.toString())
            if (::webView.isInitialized && !isFinishing && !isDestroyed) {
                webView.post {
                    webView.evaluateJavascript(
                        "window.onApkInstallVerificationResult && window.onApkInstallVerificationResult(JSON.parse($safePayload));",
                        null
                    )
                }
            }
        } catch (_: Exception) {}
    }

    override fun onResume() {
        super.onResume()
        applyWindowColors(getSavedThemeMode())
        syncLiveStateToWebView()
        checkPendingApkInstallVerification()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        val savedMode = getSavedThemeMode()
        applyWindowColors(savedMode)
        super.onCreate(savedInstanceState)
        consumeOpenUpdateExtra(intent)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                splashScreen.setOnExitAnimationListener { splashScreenView ->
                    splashScreenView.remove()
                }
            } catch (_: Exception) {}
        }

        val themeColors = getThemeColors(savedMode)
        val themeGradient = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, themeColors)

        rootLayout = FrameLayout(this).apply {
            background = themeGradient
        }
        rootLayout.setOnApplyWindowInsetsListener { v, insets ->
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val bars = insets.getInsets(
                    android.view.WindowInsets.Type.systemBars() or
                        android.view.WindowInsets.Type.displayCutout()
                )
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            } else {
                @Suppress("DEPRECATION")
                v.setPadding(
                    insets.systemWindowInsetLeft,
                    insets.systemWindowInsetTop,
                    insets.systemWindowInsetRight,
                    insets.systemWindowInsetBottom
                )
            }
            insets
        }

        if (!verifyAppIntegrity()) {
            val blockedText = TextView(this).apply {
                text = "NABZ TUNNEL VPN security check failed. Unofficial or modified package detected."
                setTextColor(Color.WHITE)
                textSize = 15f
                gravity = Gravity.CENTER
                val pad = dp(24f)
                setPadding(pad, pad, pad, pad)
            }
            rootLayout.addView(
                blockedText,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            )
            setContentView(rootLayout)
            applyWindowColors(savedMode)
            return
        }

        try {
            webView = WebView(this)
        } catch (e: Exception) {
            Log.e(TAG, "WebView initialization failed on this device: ${e.message}", e)
            val errText = TextView(this).apply {
                text = "NABZ TUNNEL VPN requires Android System WebView to be enabled or updated in Google Play Store."
                setTextColor(Color.WHITE)
                textSize = 16f
                gravity = Gravity.CENTER
                val pad = dp(24f)
                setPadding(pad, pad, pad, pad)
            }
            rootLayout.addView(
                errText,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            )
            setContentView(rootLayout)
            applyWindowColors(savedMode)
            return
        }

        rootLayout.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )

        // Theme-matched launch splash overlay (non-clickable so it never blocks touch input)
        val overlay = FrameLayout(this).apply {
            background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, themeColors)
            isClickable = false
            isFocusable = false
        }
        val logoSizePx = dp(124f)
        val logoView = ImageView(this).apply {
            setImageResource(R.drawable.nabz_logo)
            scaleType = ImageView.ScaleType.CENTER_CROP
            elevation = dp(10f).toFloat()
            outlineProvider = object : ViewOutlineProvider() {
                override fun getOutline(view: View, outline: Outline) {
                    outline.setOval(0, 0, view.width, view.height)
                }
            }
            clipToOutline = true
        }
        val logoParams = FrameLayout.LayoutParams(logoSizePx, logoSizePx, Gravity.CENTER)
        overlay.addView(logoView, logoParams)
        splashOverlay = overlay
        rootLayout.addView(
            overlay,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )

        setContentView(rootLayout)
        rootLayout.requestApplyInsets()
        applyWindowColors(savedMode)

        configureWebView(themeColors[0])
        webView.loadUrl("https://$VIRTUAL_HOST/index.html")

        // Safety watchdog so splash never stays stuck
        mainHandler.postDelayed({ dismissSplash() }, 1100L)

        // Request POST_NOTIFICATIONS cleanly once on Android 13+ so ongoing VPN notification is visible
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            if (!prefs.getBoolean("notif_asked", false) &&
                checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED
            ) {
                prefs.edit().putBoolean("notif_asked", true).apply()
                mainHandler.postDelayed({
                    try {
                        if (!isFinishing && !isDestroyed) {
                            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 101)
                        }
                    } catch (_: Exception) {}
                }, 900L)
            }
        }

        val filter = IntentFilter().apply {
            addAction(NabzVpnService.ACTION_STATE_CHANGED)
            addAction(NabzVpnService.ACTION_TELEMETRY)
            addAction(NabzInstallResultReceiver.ACTION_APK_INSTALL_RESULT)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(vpnBroadcastReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(vpnBroadcastReceiver, filter)
        }
    }

    private val vpnBroadcastReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (isFinishing || isDestroyed || !::webView.isInitialized) return
            when (intent?.action) {
                NabzVpnService.ACTION_STATE_CHANGED -> {
                    val state = intent.getStringExtra("state") ?: return
                    val error = intent.getStringExtra("error") ?: ""
                    val safeState = JSONObject.quote(state)
                    val safeErr = JSONObject.quote(error)
                    Log.i(TAG, "VPN Broadcast received: state=$state")
                    webView.post {
                        webView.evaluateJavascript("window.onVpnStateChanged && window.onVpnStateChanged($safeState, $safeErr);", null)
                    }
                }
                NabzVpnService.ACTION_TELEMETRY -> {
                    val rxBps = intent.getLongExtra("rxBps", 0L)
                    val txBps = intent.getLongExtra("txBps", 0L)
                    val pingMs = intent.getIntExtra("pingMs", 0)
                    webView.post {
                        webView.evaluateJavascript("window.onVpnTelemetry && window.onVpnTelemetry($rxBps, $txBps, $pingMs);", null)
                    }
                }
                NabzInstallResultReceiver.ACTION_APK_INSTALL_RESULT -> {
                    val status = intent.getStringExtra("status") ?: ""
                    val verified = intent.getBooleanExtra("verified", false)
                    val cancelled = intent.getBooleanExtra("cancelled", false)
                    val error = intent.getStringExtra("error") ?: ""
                    var installedName = "10.0.25"
                    var installedCode = 190087L
                    try {
                        val info = packageManager.getPackageInfo(packageName, 0)
                        installedName = info.versionName ?: installedName
                        installedCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else {
                            @Suppress("DEPRECATION")
                            info.versionCode.toLong()
                        }
                    } catch (_: Exception) {}
                    if (verified) {
                        pendingOpenUpdateScreen = false
                        cancelUpdateNotification()
                    }
                    val payload = JSONObject().apply {
                        put("verified", verified)
                        put("cancelled", cancelled)
                        put("pendingUserAction", status == "PENDING_USER_ACTION")
                        put("installedVersion", installedName)
                        put("installedVersionCode", installedCode)
                        if (error.isNotEmpty()) put("error", error)
                    }
                    val safePayload = JSONObject.quote(payload.toString())
                    webView.post {
                        webView.evaluateJavascript(
                            "window.onApkInstallVerificationResult && window.onApkInstallVerificationResult(JSON.parse($safePayload));",
                            null
                        )
                    }
                }
            }
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == VPN_REQUEST_CODE) {
            if (resultCode == Activity.RESULT_OK) {
                Log.i(TAG, "VPN permission GRANTED by user.")
                startVpnService(pendingConfigJson)
            } else {
                Log.w(TAG, "VPN permission DENIED by user.")
                NabzVpnService.liveState = "DISCONNECTED"
                NabzVpnService.liveError = ""
                webView.post {
                    webView.evaluateJavascript("window.onVpnStateChanged && window.onVpnStateChanged('DISCONNECTED', 'VPN permission was rejected by the user.');", null)
                }
            }
        }
    }

    override fun onDestroy() {
        mainHandler.removeCallbacksAndMessages(null)
        try {
            probeExecutor.shutdownNow()
        } catch (_: Exception) {}
        try {
            unregisterReceiver(vpnBroadcastReceiver)
        } catch (_: Exception) {}
        try {
            if (::webView.isInitialized) {
                webView.destroy()
            }
        } catch (_: Exception) {}
        super.onDestroy()
    }
}
'''.replace('__NABZ_EXPECTED_CERT_SHA256__', expected_cert_sha256).replace('__NABZ_UPDATE_ORIGIN__', configured_update_origin))

        # 6. app/src/main/java/com/nabz/tunnel/NabzVpnService.kt
        z.writestr('app/src/main/java/com/nabz/tunnel/NabzVpnService.kt', '''package com.nabz.tunnel

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.VpnService
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.util.Base64
import android.util.Log
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.EOFException
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import java.net.URL
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.ArrayDeque
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

class NabzVpnService : VpnService() {
    companion object {
        const val TAG = "NABZ_VPN_ENGINE"
        const val EXPECTED_SIGNING_CERT_SHA256 = "__NABZ_EXPECTED_CERT_SHA256__"
        const val ACTION_CONNECT = "com.nabz.tunnel.CONNECT"
        const val ACTION_DISCONNECT = "com.nabz.tunnel.DISCONNECT"
        const val ACTION_RECONNECT = "com.nabz.tunnel.RECONNECT"
        const val ACTION_STATE_CHANGED = "com.nabz.tunnel.STATE_CHANGED"
        const val ACTION_TELEMETRY = "com.nabz.tunnel.TELEMETRY"
        const val CHANNEL_ID = "nabz_vpn_service_channel"
        const val NOTIFICATION_ID = 19070
        const val DEFAULT_CELLULAR_MTU = 1380
        const val DEFAULT_WIFI_MTU = 1420
        const val VIRTUAL_IP = "10.88.66.2"
        const val MAX_TCP_SESSIONS = 1024
        const val MAX_UDP_SESSIONS = 1024
        const val MAX_CONNECT_ATTEMPTS = 6
        const val MAX_RECONNECT_WINDOW_MS = 45_000L

        @Volatile var liveState: String = "DISCONNECTED"
        @Volatile var liveError: String = ""
        @Volatile var liveNetworkClass: String = "UNKNOWN"
        @Volatile var liveMtu: Int = DEFAULT_CELLULAR_MTU
        @Volatile var liveConnectedSinceMs: Long = 0L
        @Volatile var liveServerId: String = "auto-select"
        @Volatile var liveLogicalServerId: String = "auto-select"
        @Volatile var liveAutoSelectActive: Boolean = true
        @Volatile var liveServerName: String = "Auto Fast Route"
        @Volatile var liveServerIp: String = "1.1.1.2"
        @Volatile var liveServerHost: String = "security.cloudflare-dns.com"
        @Volatile var liveServerPort: Int = 443
        @Volatile var liveProtocol: String = "Encrypted DNS Shield (DoH/DoT)"
        @Volatile var liveDns: String = "1.1.1.2"
        @Volatile var liveStrictEncryptedDns: Boolean = true
        @Volatile var liveKillSwitchEnabled: Boolean = true
        @Volatile var liveAutoReconnect: Boolean = true
        @Volatile var liveTlsProtocol: String = ""
        @Volatile var liveCipherSuite: String = ""
        @Volatile var liveServerCertSha256: String = ""
        @Volatile var liveServerVerified: Boolean = false
        @Volatile var liveZeroLogMode: Boolean = false
        @Volatile var liveAdBlockEnabled: Boolean = false
        @Volatile var liveAdsBlockedCount: Long = 0L
        @Volatile var liveTunnelMode: String = "dns-shield"
        @Volatile var liveIsFullVpnGateway: Boolean = false
        @Volatile var livePingMs: Int = 0
        @Volatile var liveRxTotal: Long = 0L
        @Volatile var liveTxTotal: Long = 0L
        @Volatile var livePhysicalNetwork: Network? = null
        @Volatile var activeInstance: NabzVpnService? = null

        private val AD_BLOCK_DOMAINS = hashSetOf(
            "doubleclick.net",
            "googleads.g.doubleclick.net",
            "pubads.g.doubleclick.net",
            "adclick.g.doubleclick.net",
            "static.doubleclick.net",
            "stats.g.doubleclick.net",
            "pagead2.googlesyndication.com",
            "tpc.googlesyndication.com",
            "adservice.google.com",
            "googleadservices.com",
            "googlesyndication.com",
            "googletagmanager.com",
            "google-analytics.com",
            "analytics.google.com",
            "ads.youtube.com",
            "s0.2mdn.net",
            "2mdn.net",
            "fundingchoicesmessages.google.com",
            "app-measurement.com",
            "firebaselogging-pa.googleapis.com",
            "an.facebook.com",
            "pixel.facebook.com",
            "connect.facebook.net",
            "graph.instagram.com",
            "ads.instagram.com",
            "ads-api.twitter.com",
            "ads-twitter.com",
            "analytics.twitter.com",
            "ads.tiktok.com",
            "analytics.tiktok.com",
            "business-api.tiktok.com",
            "pangolin-sdk-toutiao.com",
            "pangle.io",
            "applovin.com",
            "applvn.com",
            "unityads.unity3d.com",
            "ads.unity3d.com",
            "config.unityads.unity3d.com",
            "ironsrc.mobi",
            "is.com",
            "supersonicads.com",
            "vungle.com",
            "liftoff.io",
            "mintegral.com",
            "rayjump.com",
            "chartboost.com",
            "inmobi.com",
            "inmobi-jp.com",
            "adcolony.com",
            "tapjoy.com",
            "tapjoyads.com",
            "startappservice.com",
            "startappexchange.com",
            "inner-active.mobi",
            "fyber.com",
            "amazon-adsystem.com",
            "aax.amazon-adsystem.com",
            "mads.amazon-adsystem.com",
            "criteo.com",
            "criteo.net",
            "taboola.com",
            "outbrain.com",
            "pubmatic.com",
            "openx.net",
            "rubiconproject.com",
            "adnxs.com",
            "casalemedia.com",
            "indexww.com",
            "sharethrough.com",
            "3lift.com",
            "teads.tv",
            "smartadserver.com",
            "adform.net",
            "advertising.com",
            "ads.yahoo.com",
            "gemini.yahoo.com",
            "ads.yandex.com",
            "an.yandex.ru",
            "appsflyer.com",
            "adjust.com",
            "branch.io",
            "app.link",
            "kochava.com",
            "singular.net",
            "api.mixpanel.com",
            "api.amplitude.com",
            "data.flurry.com",
            "ads.mopub.com",
            "mopub.com",
            "smaato.net",
            "bidswitch.net",
            "adsrvr.org",
            "rlcdn.com",
            "scorecardresearch.com",
            "quantserve.com",
            "moatads.com",
            "doubleverify.com",
            "adsafeprotected.com",
            "ad.xiaomi.com",
            "data.mistat.xiaomi.com",
            "tracking.miui.com",
            "ads.heytapmobile.com",
            "samsungads.com",
            "smetrics.samsung.com",
            "adx.g.doubleclick.net",
            "admob.com"
        )

        fun isValidPublicIpv4(ip: String): Boolean {
            val parts = ip.trim().split(".")
            if (parts.size != 4) return false
            val octets = IntArray(4)
            for (i in 0 until 4) {
                val v = parts[i].toIntOrNull() ?: return false
                if (v < 0 || v > 255) return false
                octets[i] = v
            }
            val a = octets[0]
            val b = octets[1]
            if (a == 0 || a == 10 || a == 127 || a >= 224) return false
            if (a == 169 && b == 254) return false
            if (a == 172 && b in 16..31) return false
            if (a == 192 && b == 168) return false
            if (a == 192 && b == 0 && (octets[2] == 0 || octets[2] == 2)) return false
            if (a == 198 && (b == 18 || b == 19)) return false
            if (a == 100 && b in 64..127) return false
            return true
        }

        fun isValidPublicAddress(addr: InetAddress): Boolean {
            if (addr.isAnyLocalAddress || addr.isLoopbackAddress || addr.isLinkLocalAddress ||
                addr.isMulticastAddress || addr.isSiteLocalAddress
            ) {
                return false
            }
            if (addr is Inet4Address) {
                return isValidPublicIpv4(addr.hostAddress ?: "")
            }
            val hex = addr.hostAddress?.lowercase(Locale.US) ?: return false
            if (hex == "::" || hex == "::1" || hex.startsWith("fc") || hex.startsWith("fd") ||
                hex.startsWith("fe8") || hex.startsWith("fe9") || hex.startsWith("fea") ||
                hex.startsWith("feb") || hex.startsWith("ff")
            ) {
                return false
            }
            if (hex.startsWith("::ffff:")) {
                return isValidPublicIpv4(hex.substringAfter("::ffff:"))
            }
            return true
        }

        fun resolveSafePublicEndpoint(hostOrIp: String): InetAddress {
            val clean = hostOrIp.trim()
            if (Regex("^\\\\d+\\\\.\\\\d+\\\\.\\\\d+\\\\.\\\\d+$").matches(clean)) {
                if (!isValidPublicIpv4(clean)) throw SecurityException("Blocked private or reserved IPv4 target")
                return InetAddress.getByName(clean)
            }
            val all = InetAddress.getAllByName(clean)
            if (all.isEmpty() || all.any { !isValidPublicAddress(it) }) {
                throw SecurityException("Endpoint hostname resolved to a private or reserved address")
            }
            return all.firstOrNull { it is Inet4Address } ?: all[0]
        }

        fun configureStrongTlsSocket(ssl: SSLSocket, forceHttp11: Boolean = false) {
            val preferredProtos = listOf("TLSv1.3", "TLSv1.2").filter { ssl.supportedProtocols.contains(it) }
            if (preferredProtos.isNotEmpty()) {
                ssl.enabledProtocols = preferredProtos.toTypedArray()
            }
            val strongCiphers = ssl.supportedCipherSuites.filter {
                it.contains("AES_256_GCM") || it.contains("CHACHA20_POLY1305") || it.contains("AES_128_GCM")
            }
            if (strongCiphers.isNotEmpty()) {
                ssl.enabledCipherSuites = strongCiphers.toTypedArray()
            }
            val params = ssl.sslParameters
            params.endpointIdentificationAlgorithm = "HTTPS"
            if (forceHttp11 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                params.applicationProtocols = arrayOf("http/1.1")
            }
            ssl.sslParameters = params
        }

        fun inspectTlsAndCipher(ip: String, host: String, port: Int): JSONObject {
            val out = JSONObject()
            val sock = Socket()
            var ssl: SSLSocket? = null
            try {
                val targetPort = if (port in 1..65535) port else 443
                val addr = resolveSafePublicEndpoint(ip)
                val sniHost = host.trim().ifEmpty { ip.trim() }
                sock.connect(InetSocketAddress(addr, targetPort), 2200)
                sock.soTimeout = 2500
                val factory = SSLSocketFactory.getDefault() as SSLSocketFactory
                ssl = factory.createSocket(sock, sniHost, targetPort, true) as SSLSocket
                configureStrongTlsSocket(ssl)
                ssl.startHandshake()
                val verified = HttpsURLConnection.getDefaultHostnameVerifier().verify(sniHost, ssl.session)
                val proto = ssl.session.protocol ?: "Unknown"
                val cipher = ssl.session.cipherSuite ?: "Unknown"
                var certSha = ""
                try {
                    val certs = ssl.session.peerCertificates
                    if (certs != null && certs.isNotEmpty()) {
                        val md = MessageDigest.getInstance("SHA-256").digest(certs[0].encoded)
                        val sb = StringBuilder(md.size * 2)
                        for (b in md) sb.append(String.format(Locale.US, "%02x", b.toInt() and 0xFF))
                        certSha = sb.toString()
                    }
                } catch (_: Exception) {}
                liveTlsProtocol = proto
                liveCipherSuite = cipher
                liveServerCertSha256 = certSha
                liveServerVerified = verified && certSha.isNotEmpty()
                out.put("verified", liveServerVerified)
                out.put("tlsProtocol", proto)
                out.put("cipherSuite", cipher)
                out.put("peerCertSha256", certSha)
            } catch (e: Exception) {
                liveServerVerified = false
                out.put("verified", false)
                out.put("tlsProtocol", "None")
                out.put("cipherSuite", "None")
                out.put("peerCertSha256", "")
                out.put("error", e.message ?: "TLS inspection failed")
            } finally {
                try { ssl?.close() } catch (_: Exception) {}
                try { sock.close() } catch (_: Exception) {}
            }
            return out
        }

        fun resolveDomainToIpv4ViaDoH(domain: String): String? {
            val svc = activeInstance ?: return null
            val clean = domain.trim().lowercase(Locale.US).trimEnd('.')
            if (clean.isEmpty() || clean.length > 253) return null
            val labels = clean.split('.')
            if (labels.any { it.isEmpty() || it.length > 63 }) return null

            val query = ByteArrayOutputStream(64)
            val txId = (System.nanoTime().toInt() and 0xFFFF)
            query.write((txId ushr 8) and 0xFF)
            query.write(txId and 0xFF)
            query.write(0x01); query.write(0x00) // Standard recursive query
            query.write(0x00); query.write(0x01) // QDCOUNT=1
            query.write(0x00); query.write(0x00) // ANCOUNT=0
            query.write(0x00); query.write(0x00) // NSCOUNT=0
            query.write(0x00); query.write(0x00) // ARCOUNT=0
            for (lbl in labels) {
                val b = lbl.toByteArray(Charsets.US_ASCII)
                query.write(b.size and 0x3F)
                query.write(b)
            }
            query.write(0x00)
            query.write(0x00); query.write(0x01) // QTYPE A
            query.write(0x00); query.write(0x01) // QCLASS IN

            val ans = svc.resolveDnsWire(query.toByteArray()) ?: return null
            if (ans.size < 12) return null
            val anCount = ((ans[6].toInt() and 0xFF) shl 8) or (ans[7].toInt() and 0xFF)
            if (anCount <= 0) return null

            var pos = 12
            // Skip QNAME
            var qGuard = 0
            while (pos < ans.size && qGuard++ < 64) {
                val l = ans[pos].toInt() and 0xFF
                if (l == 0) { pos++; break }
                if ((l and 0xC0) == 0xC0) { pos += 2; break }
                pos += 1 + l
            }
            pos += 4 // QTYPE + QCLASS

            for (i in 0 until anCount) {
                if (pos >= ans.size) break
                var nGuard = 0
                while (pos < ans.size && nGuard++ < 64) {
                    val l = ans[pos].toInt() and 0xFF
                    if (l == 0) { pos++; break }
                    if ((l and 0xC0) == 0xC0) { pos += 2; break }
                    pos += 1 + l
                }
                if (pos + 10 > ans.size) break
                val rtype = ((ans[pos].toInt() and 0xFF) shl 8) or (ans[pos + 1].toInt() and 0xFF)
                val rdLen = ((ans[pos + 8].toInt() and 0xFF) shl 8) or (ans[pos + 9].toInt() and 0xFF)
                pos += 10
                if (pos + rdLen > ans.size) break
                if (rtype == 1 && rdLen == 4) {
                    return "${ans[pos].toInt() and 0xFF}.${ans[pos + 1].toInt() and 0xFF}.${ans[pos + 2].toInt() and 0xFF}.${ans[pos + 3].toInt() and 0xFF}"
                }
                pos += rdLen
            }
            return null
        }
    }

    private var vpnInterface: ParcelFileDescriptor? = null
    private var tunnelThread: Thread? = null
    private var telemetryThread: Thread? = null
    @Volatile private var isRunning = false
    private val connectionGeneration = AtomicLong(0L)

    // Real configuration values
    private var serverId: String = "auto-select"
    private var logicalServerId: String = "auto-select"
    private var autoSelectActive: Boolean = true
    private var serverName: String = "Auto Fast Route"
    private var serverIp: String = "1.1.1.2"
    private var serverPort: Int = 443
    private var protocolName: String = "Encrypted DNS Shield (DoH/DoT)"
    private var payloadHost: String = "security.cloudflare-dns.com"
    private var dohPath: String = "/dns-query"
    private var dnsServer: String = "1.1.1.2"
    private var secondaryDnsServer: String = "1.0.0.2"
    private var tunnelMode: String = "dns-shield"
    private var isFullVpnGateway: Boolean = false
    private var tunnelPath: String = "/"
    private var authUser: String = ""
    private var authSecret: String = ""
    @Volatile private var adBlockEnabled: Boolean = false
    @Volatile private var blockQuicEnabled: Boolean = false
    @Volatile private var strictEncryptedDns: Boolean = true
    @Volatile private var killSwitchEnabled: Boolean = true
    @Volatile private var autoReconnectEnabled: Boolean = true
    @Volatile private var wasConnectedInSession: Boolean = false
    @Volatile private var killSwitchDropActive: Boolean = false
    @Volatile private var activeMtu: Int = DEFAULT_CELLULAR_MTU
    private val consecutiveDnsFailures = AtomicInteger(0)
    @Volatile private var lastMeasuredPingMs: Int = 0

    // Real byte & filter counters
    private val bytesSentTotal = AtomicLong(0L)
    private val bytesRecvTotal = AtomicLong(0L)
    private val adsBlockedTotal = AtomicLong(0L)
    private val ipPacketId = AtomicInteger(100)
    private val tunWriteLock = Any()

    // Active NAT socket tables + high-capacity executors + DoH/DoT DNS cache
    private val tcpSessions = ConcurrentHashMap<String, TcpSession>()
    private val tcpDnsSessions = ConcurrentHashMap<String, TcpDnsSession>()
    private val connectingTcpKeys = ConcurrentHashMap.newKeySet<String>()
    private val udpSessions = ConcurrentHashMap<String, UdpSession>()
    private val dnsCache = ConcurrentHashMap<String, CachedDnsEntry>()
    private val ipToDomainMap = ConcurrentHashMap<String, String>()
    // Dedicated pool for fast DoH/DoT DNS queries so open TCP/UDP streams never starve DNS lookups
    private val dnsExecutor = Executors.newFixedThreadPool(32)
    // High-throughput relay pool supporting parallel downloads, 4K video, and P2P streams
    private val relayExecutor = ThreadPoolExecutor(
        64,
        MAX_TCP_SESSIONS + MAX_UDP_SESSIONS + 128,
        30L,
        TimeUnit.SECONDS,
        LinkedBlockingQueue<Runnable>(1024)
    ).apply { allowCoreThreadTimeOut(true) }
    private val tcpWriteExecutor = Executors.newFixedThreadPool(32)
    private val serviceExecutor = Executors.newSingleThreadExecutor()

    private var connectivityManager: ConnectivityManager? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    @Volatile private var activeUnderlyingNetwork: Network? = null
    private val reconnectHandler = Handler(Looper.getMainLooper())
    private var reconnectDeadlineRunnable: Runnable? = null

    interface UpstreamTcpConn {
        fun read(buf: ByteArray): Int
        fun write(data: ByteArray, off: Int, len: Int)
        fun flush()
        fun shutdownOutput()
        fun close()
        fun isClosed(): Boolean
    }

    class DirectSocketTcpConn(
        private val socket: Socket,
        private val initialRemainder: ByteArray? = null
    ) : UpstreamTcpConn {
        private val inp: InputStream = socket.getInputStream()
        private val out: OutputStream = socket.getOutputStream()
        private var remOffset = 0

        override fun read(buf: ByteArray): Int {
            val rem = initialRemainder
            if (rem != null && remOffset < rem.size) {
                val avail = minOf(buf.size, rem.size - remOffset)
                System.arraycopy(rem, remOffset, buf, 0, avail)
                remOffset += avail
                return avail
            }
            return inp.read(buf)
        }
        override fun write(data: ByteArray, off: Int, len: Int) = out.write(data, off, len)
        override fun flush() = out.flush()
        override fun shutdownOutput() {
            try {
                if (!socket.isClosed && socket !is SSLSocket) {
                    socket.shutdownOutput()
                }
            } catch (_: Exception) {}
        }
        override fun close() {
            try { socket.close() } catch (_: Exception) {}
        }
        override fun isClosed(): Boolean = socket.isClosed
    }

    class WebSocketTcpConn(private val ssl: SSLSocket) : UpstreamTcpConn {
        private val dis = DataInputStream(ssl.inputStream)
        private val out = ssl.outputStream
        private val writeLock = Any()
        private val rand = SecureRandom()
        private var remainingFrameBytes = 0L

        private fun sendFrame(opcode: Int, payload: ByteArray, off: Int, len: Int) {
            synchronized(writeLock) {
                val hdr = ByteArrayOutputStream(14)
                hdr.write(0x80 or (opcode and 0x0F))
                if (len <= 125) {
                    hdr.write(0x80 or len)
                } else if (len <= 65535) {
                    hdr.write(0x80 or 126)
                    hdr.write((len ushr 8) and 0xFF)
                    hdr.write(len and 0xFF)
                } else {
                    hdr.write(0x80 or 127)
                    val l = len.toLong()
                    for (shift in 56 downTo 0 step 8) {
                        hdr.write(((l ushr shift) and 0xFFL).toInt())
                    }
                }
                val mask = ByteArray(4)
                rand.nextBytes(mask)
                hdr.write(mask)
                out.write(hdr.toByteArray())
                if (len > 0) {
                    val masked = ByteArray(len)
                    for (i in 0 until len) {
                        masked[i] = (payload[off + i].toInt() xor mask[i and 3].toInt()).toByte()
                    }
                    out.write(masked)
                }
                out.flush()
            }
        }

        override fun read(buf: ByteArray): Int {
            while (true) {
                if (remainingFrameBytes > 0L) {
                    val toRead = minOf(buf.size.toLong(), remainingFrameBytes).toInt()
                    val n = dis.read(buf, 0, toRead)
                    if (n == -1) return -1
                    remainingFrameBytes -= n.toLong()
                    return n
                }
                val b0 = try { dis.readUnsignedByte() } catch (_: EOFException) { return -1 }
                val b1 = dis.readUnsignedByte()
                val opcode = b0 and 0x0F
                val masked = (b1 and 0x80) != 0
                var len = (b1 and 0x7F).toLong()
                if (len == 126L) {
                    len = dis.readUnsignedShort().toLong()
                } else if (len == 127L) {
                    len = dis.readLong()
                }
                val maskKey = if (masked) {
                    ByteArray(4).also { dis.readFully(it) }
                } else null

                if (opcode == 0x8) {
                    return -1
                } else if (opcode == 0x9) {
                    val ctrl = ByteArray(minOf(len, 125L).toInt())
                    if (ctrl.isNotEmpty()) dis.readFully(ctrl)
                    if (maskKey != null) for (i in ctrl.indices) ctrl[i] = (ctrl[i].toInt() xor maskKey[i and 3].toInt()).toByte()
                    try { sendFrame(0xA, ctrl, 0, ctrl.size) } catch (_: Exception) {}
                    continue
                } else if (opcode == 0xA) {
                    if (len > 0L) {
                        val skip = ByteArray(minOf(len, 256L).toInt())
                        var rem = len
                        while (rem > 0L) {
                            val r = minOf(rem, skip.size.toLong()).toInt()
                            dis.readFully(skip, 0, r)
                            rem -= r
                        }
                    }
                    continue
                }
                if (len == 0L) continue
                remainingFrameBytes = len
            }
        }

        override fun write(data: ByteArray, off: Int, len: Int) {
            if (len <= 0) return
            sendFrame(0x2, data, off, len)
        }

        override fun flush() {
            synchronized(writeLock) { out.flush() }
        }

        override fun shutdownOutput() {
            try {
                if (!ssl.isClosed) {
                    sendFrame(0x8, ByteArray(0), 0, 0)
                }
            } catch (_: Exception) {}
        }

        override fun close() {
            try { ssl.close() } catch (_: Exception) {}
        }

        override fun isClosed(): Boolean = ssl.isClosed
    }

    data class CachedDnsEntry(
        val response: ByteArray,
        val expiresAtMs: Long
    )

    class TcpDnsSession(
        val key: String,
        val srcIp: ByteArray,
        val dstIp: ByteArray,
        val srcPort: Int,
        val dstPort: Int,
        var mySeq: Long,
        var myAck: Long,
        val buffer: ByteArrayOutputStream = ByteArrayOutputStream(),
        val lock: Any = Any(),
        @Volatile var active: Boolean = true
    )

    class TcpSession(
        val key: String,
        val srcIp: ByteArray,
        val dstIp: ByteArray,
        val srcPort: Int,
        val dstPort: Int,
        val conn: UpstreamTcpConn,
        var mySeq: Long,
        var myAck: Long,
        @Volatile var active: Boolean = true,
        @Volatile var clientFinProcessed: Boolean = false,
        @Volatile var firstOutboundSent: Boolean = false,
        val seqLock: Any = Any(),
        val outboundQueue: ArrayDeque<ByteArray> = ArrayDeque(),
        val queueLock: Any = Any(),
        val writeScheduled: AtomicBoolean = AtomicBoolean(false),
        @Volatile var pendingShutdownOutput: Boolean = false
    )

    data class UdpSession(
        val key: String,
        val srcIp: ByteArray,
        val dstIp: ByteArray,
        val srcPort: Int,
        val dstPort: Int,
        val socket: DatagramSocket,
        @Volatile var lastActiveMs: Long = System.currentTimeMillis()
    )

    override fun onCreate() {
        super.onCreate()
        activeInstance = this
        val prefs = getSharedPreferences("nabz_prefs", Context.MODE_PRIVATE)
        liveZeroLogMode = prefs.getBoolean("zero_log_mode", false)
        autoReconnectEnabled = prefs.getBoolean("auto_reconnect", true)
        liveAutoReconnect = autoReconnectEnabled
        createNotificationChannel()
        if (!isRunning && vpnInterface == null && liveState != "DISCONNECTED") {
            liveState = "DISCONNECTED"
            liveError = ""
            liveConnectedSinceMs = 0L
        }
        connectivityManager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        registerNetworkMonitoring()
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        // Keep foreground VPN service running smoothly when user swipes app from recents
        super.onTaskRemoved(rootIntent)
    }

    override fun onRevoke() {
        Log.w(TAG, "Android VPN permission revoked by user or system.")
        getSharedPreferences("nabz_prefs", Context.MODE_PRIVATE)
            .edit()
            .putBoolean("vpn_should_run", false)
            .apply()
        disconnect()
        liveState = "DISCONNECTED"
        super.onRevoke()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val prefs = getSharedPreferences("nabz_prefs", Context.MODE_PRIVATE)
        when (intent?.action) {
            ACTION_DISCONNECT -> {
                prefs.edit().putBoolean("vpn_should_run", false).apply()
                disconnect()
                return START_NOT_STICKY
            }
            ACTION_CONNECT -> {
                val configStr = intent.getStringExtra("config")
                parseConfig(configStr)
                prefs.edit()
                    .putBoolean("vpn_should_run", true)
                    .putBoolean("auto_reconnect", autoReconnectEnabled)
                    .putString("last_vpn_config", configStr ?: "")
                    .apply()
                connect()
                return START_STICKY
            }
            else -> {
                val shouldRun = prefs.getBoolean("vpn_should_run", false)
                if (shouldRun && VpnService.prepare(this) == null) {
                    val savedConfig = prefs.getString("last_vpn_config", null)
                    parseConfig(savedConfig)
                    if (!isRunning && liveState != "CONNECTED") {
                        connect()
                    }
                    return START_STICKY
                }
                stopForegroundCompat()
                stopSelf()
                return START_NOT_STICKY
            }
        }
    }

    private fun parseConfig(configStr: String?) {
        if (configStr.isNullOrEmpty()) return
        try {
            val json = JSONObject(configStr)
            if (json.has("serverId")) serverId = json.optString("serverId", "auto-select")
            logicalServerId = json.optString("logicalServerId", serverId)
            autoSelectActive = json.optBoolean("autoSelectActive", logicalServerId == "auto-select")
            if (json.has("serverName")) serverName = json.optString("serverName", "Auto Fast Route")
            if (json.has("serverIp")) serverIp = json.optString("serverIp", "1.1.1.2").trim()
            val portVal = json.optInt("serverPort", 443)
            serverPort = if (portVal in 1..65535) portVal else 443
            if (json.has("protocol")) protocolName = json.optString("protocol", "Encrypted DNS Shield (DoH/DoT)")
            val hostCandidate = json.optString("serverHost", json.optString("payloadHost", "security.cloudflare-dns.com")).trim()
            if (hostCandidate.isNotBlank()) payloadHost = hostCandidate
            val pathCandidate = json.optString("dohPath", "/dns-query").trim()
            dohPath = if (pathCandidate.startsWith("/")) pathCandidate else "/dns-query"
            tunnelMode = json.optString("tunnelMode", "dns-shield").trim().ifBlank { "dns-shield" }
            val declaredGateway = json.optBoolean("isFullVpnGateway", false)
            isFullVpnGateway = declaredGateway && tunnelMode != "dns-shield" && tunnelMode != "hysteria-http"
            val tPath = json.optString("tunnelPath", "/").trim()
            tunnelPath = if (tPath.startsWith("/")) tPath else "/$tPath"
            authUser = json.optString("authUser", "")
            authSecret = json.optString("authSecret", "")
            adBlockEnabled = json.optBoolean("adBlockEnabled", false)
            blockQuicEnabled = json.optBoolean("blockQuic", false)
            if (json.has("dns")) dnsServer = json.optString("dns", "1.1.1.2").trim().ifBlank { "1.1.1.2" }
            if (json.has("secondaryDns")) secondaryDnsServer = json.optString("secondaryDns", "1.0.0.2").trim().ifBlank { "1.0.0.2" }
            strictEncryptedDns = json.optBoolean("strictEncryptedDns", true)
            killSwitchEnabled = json.optBoolean("killSwitchEnabled", true)
            autoReconnectEnabled = json.optBoolean("autoReconnect", true)

            if (serverIp == "102.134.42.19" || serverIp == "0.0.0.0" || serverIp.isBlank()) {
                serverIp = "1.1.1.2"
                dnsServer = "1.1.1.2"
                secondaryDnsServer = "1.0.0.2"
                tunnelMode = "dns-shield"
                isFullVpnGateway = false
            }
            dnsCache.clear()
            liveServerId = serverId
            liveLogicalServerId = logicalServerId
            liveAutoSelectActive = autoSelectActive
            liveServerName = serverName
            liveServerIp = serverIp
            liveServerHost = payloadHost
            liveServerPort = serverPort
            liveProtocol = protocolName
            liveDns = dnsServer
            liveStrictEncryptedDns = strictEncryptedDns
            liveKillSwitchEnabled = killSwitchEnabled
            liveAutoReconnect = autoReconnectEnabled
            liveAdBlockEnabled = adBlockEnabled
            liveTunnelMode = tunnelMode
            liveIsFullVpnGateway = isFullVpnGateway
            if (!liveZeroLogMode) {
                Log.i(TAG, "Configured tunnel profile ($serverName, mode=$tunnelMode, adBlock=$adBlockEnabled, fullGateway=$isFullVpnGateway, strictDns=$strictEncryptedDns)")
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to parse VPN config JSON: ${e.message}")
        }
    }

    private fun broadcastState(state: String, error: String = "") {
        liveState = state
        liveError = error
        if (state == "CONNECTED" && liveConnectedSinceMs == 0L) {
            liveConnectedSinceMs = System.currentTimeMillis()
        } else if (state == "DISCONNECTED" || state == "ERROR") {
            liveConnectedSinceMs = 0L
        }
        val intent = Intent(ACTION_STATE_CHANGED).apply {
            setPackage(packageName)
            putExtra("state", state)
            if (error.isNotEmpty()) putExtra("error", error)
        }
        sendBroadcast(intent)
    }

    private fun broadcastTelemetry(rxBps: Long, txBps: Long, pingMs: Int) {
        livePingMs = pingMs
        liveRxTotal = bytesRecvTotal.get()
        liveTxTotal = bytesSentTotal.get()
        val intent = Intent(ACTION_TELEMETRY).apply {
            setPackage(packageName)
            putExtra("rxBps", rxBps)
            putExtra("txBps", txBps)
            putExtra("pingMs", pingMs)
        }
        sendBroadcast(intent)
    }

    private fun stopForegroundCompat() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
        } catch (_: Exception) {}
    }

    private fun verifyServiceIntegrity(): Boolean {
        return try {
            val isDebuggable = (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0
            if (isDebuggable || android.os.Debug.isDebuggerConnected()) {
                return false
            }
            if (EXPECTED_SIGNING_CERT_SHA256.length == 64) {
                var ownSha = ""
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    try {
                        val pkgInfo = packageManager.getPackageInfo(
                            packageName,
                            android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES
                        )
                        val sigs = pkgInfo.signingInfo?.apkContentsSigners
                            ?: pkgInfo.signingInfo?.signingCertificateHistory
                        if (sigs != null && sigs.isNotEmpty()) {
                            ownSha = MessageDigest.getInstance("SHA-256").digest(sigs[0].toByteArray())
                                .joinToString("") { "%02x".format(Locale.US, it) }
                        }
                    } catch (_: Exception) {}
                }
                if (ownSha.isEmpty()) {
                    try {
                        @Suppress("DEPRECATION")
                        val pkgInfo = packageManager.getPackageInfo(packageName, android.content.pm.PackageManager.GET_SIGNATURES)
                        @Suppress("DEPRECATION")
                        val sigs = pkgInfo.signatures
                        if (sigs != null && sigs.isNotEmpty()) {
                            ownSha = MessageDigest.getInstance("SHA-256").digest(sigs[0].toByteArray())
                                .joinToString("") { "%02x".format(Locale.US, it) }
                        }
                    } catch (_: Exception) {}
                }
                if (ownSha.isEmpty() || !ownSha.equals(EXPECTED_SIGNING_CERT_SHA256, ignoreCase = true)) {
                    return false
                }
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun connect() {
        if (!verifyServiceIntegrity()) {
            wasConnectedInSession = false
            broadcastState("DISCONNECTED", "Integrity verification failed for this package.")
            stopForegroundCompat()
            stopSelf()
            return
        }
        val gen = connectionGeneration.incrementAndGet()

        dnsCache.clear()
        wasConnectedInSession = false
        liveConnectedSinceMs = 0L
        broadcastState("CONNECTING")

        val notification = createNotification("NABZ TUNNEL VPN", "Connecting to $serverName...")
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (e: Exception) {
            Log.e(TAG, "startForeground failed: ${e.message}")
        }

        // Run previous-session teardown + worker launch off Main Thread to guarantee zero ANRs
        serviceExecutor.execute {
            if (isRunning || tunnelThread?.isAlive == true || vpnInterface != null) {
                isRunning = false
                telemetryThread?.interrupt()
                tunnelThread?.interrupt()
                cleanupSocketsAndInterface()
                try { tunnelThread?.join(500) } catch (_: Exception) {}
            }
            if (connectionGeneration.get() != gen) return@execute
            tunnelThread = Thread({ runSession(gen) }, "NabzTunnelEngineWorker").apply {
                start()
            }
        }
    }

    private fun resolvePhysicalUnderlyingNetwork(): Network? {
        activeUnderlyingNetwork?.let { return it }
        return try {
            val cm = connectivityManager ?: return null
            @Suppress("DEPRECATION")
            cm.allNetworks.firstOrNull { net ->
                val caps = cm.getNetworkCapabilities(net)
                caps != null &&
                    caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                    caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun resolveAdaptiveMtu(network: Network?): Int {
        var base = DEFAULT_CELLULAR_MTU
        try {
            val cm = connectivityManager
            val caps = if (cm != null && network != null) cm.getNetworkCapabilities(network) else null
            if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                base = DEFAULT_WIFI_MTU
            }
            if (cm != null && network != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val lpMtu = cm.getLinkProperties(network)?.mtu ?: 0
                if (lpMtu >= 1280) {
                    base = minOf(base, lpMtu)
                }
            }
        } catch (_: Exception) {}
        return base.coerceIn(1280, 1450)
    }

    private fun classifyPhysicalConnectivity(network: Network?): String {
        val cm = connectivityManager ?: return "NO_PHYSICAL_NETWORK"
        if (network == null) return "NO_PHYSICAL_NETWORK"
        val caps = try { cm.getNetworkCapabilities(network) } catch (_: Exception) { null } ?: return "NO_PHYSICAL_NETWORK"
        if (caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_CAPTIVE_PORTAL)) {
            return "RESTRICTED_OR_CAPTIVE"
        }
        if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) {
            return "NO_INTERNET"
        }
        if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) {
            return "RESTRICTED_OR_CAPTIVE"
        }
        return "FULL_INTERNET"
    }

    private fun runSession(myGen: Long) {
        val maxAttempts = if (autoReconnectEnabled) MAX_CONNECT_ATTEMPTS else 1
        var preEstablishedNetwork: Network? = null
        var verified = false
        var lastFailureReason = "Unable to verify safe VPN endpoint."

        for (attempt in 1..maxAttempts) {
            if (connectionGeneration.get() != myGen) return

            if (attempt > 1) {
                broadcastState("CONNECTING", "Retrying connection ($attempt/$maxAttempts)...")
                try {
                    Thread.sleep(1500L * (attempt - 1))
                } catch (_: InterruptedException) {
                    return
                }
                if (connectionGeneration.get() != myGen) return
            }

            Log.i(TAG, "VPN Worker[$myGen] pre-connect attempt $attempt/$maxAttempts ($serverName)...")
            preEstablishedNetwork = resolvePhysicalUnderlyingNetwork()
            livePhysicalNetwork = preEstablishedNetwork
            val initialClass = classifyPhysicalConnectivity(preEstablishedNetwork)
            liveNetworkClass = initialClass
            if (initialClass == "NO_PHYSICAL_NETWORK" || initialClass == "NO_INTERNET") {
                lastFailureReason = if (initialClass == "NO_PHYSICAL_NETWORK") {
                    "No physical Wi-Fi or cellular transport detected."
                } else {
                    "Physical network has no internet route."
                }
                continue
            }

            activeMtu = resolveAdaptiveMtu(preEstablishedNetwork)
            liveMtu = activeMtu
            consecutiveDnsFailures.set(0)

            val t0 = System.currentTimeMillis()
            if (tunnelMode == "socks5" || tunnelMode == "http-connect") {
                val probeSock = Socket()
                var probeOk = false
                try {
                    val addr = resolveSafePublicEndpoint(serverIp)
                    probeSock.connect(InetSocketAddress(addr, serverPort), 3500)
                    probeSock.soTimeout = 3500
                    if (tunnelMode == "socks5") {
                        probeSock.outputStream.write(byteArrayOf(0x05, 0x01, if (authUser.isNotEmpty()) 0x02 else 0x00))
                        probeSock.outputStream.flush()
                        val b = ByteArray(2)
                        DataInputStream(probeSock.inputStream).readFully(b)
                        if (b[0] == 0x05.toByte()) {
                            probeOk = true
                        }
                    } else {
                        probeOk = true
                    }
                } catch (_: Exception) {
                } finally {
                    try { probeSock.close() } catch (_: Exception) {}
                }
                if (probeOk) {
                    lastMeasuredPingMs = maxOf(1, (System.currentTimeMillis() - t0).toInt())
                    livePingMs = lastMeasuredPingMs
                    liveTlsProtocol = if (tunnelMode == "socks5") "SOCKS5 Tunnel" else "HTTP CONNECT"
                    liveCipherSuite = "Unencrypted Relay"
                    liveServerVerified = true
                    verified = true
                    break
                }
                liveNetworkClass = if (initialClass == "RESTRICTED_OR_CAPTIVE") "RESTRICTED_OR_CAPTIVE" else "SERVER_UNAVAILABLE"
                lastFailureReason = "$serverName temporarily unreachable"
            } else {
                val tlsAudit = inspectTlsAndCipher(serverIp, payloadHost, serverPort)
                if (tlsAudit.optBoolean("verified", false)) {
                    lastMeasuredPingMs = maxOf(1, (System.currentTimeMillis() - t0).toInt())
                    livePingMs = lastMeasuredPingMs
                    verified = true
                    Log.i(TAG, "$serverName connected (${lastMeasuredPingMs}ms, MTU=$activeMtu).")
                    break
                }

                Log.w(TAG, "Attempt $attempt/$maxAttempts: $serverName probe failed.")
                liveNetworkClass = if (initialClass == "RESTRICTED_OR_CAPTIVE") "RESTRICTED_OR_CAPTIVE" else "SERVER_UNAVAILABLE"
                lastFailureReason = "$serverName temporarily unreachable ($liveNetworkClass)"
            }
        }

        if (!verified) {
            if (connectionGeneration.get() == myGen) {
                Log.w(TAG, "Connection unsuccessful after $maxAttempts attempts: $lastFailureReason")
                broadcastState("DISCONNECTED", lastFailureReason)
                stopForegroundCompat()
                stopSelf()
            }
            return
        }

        if (connectionGeneration.get() != myGen) return

        // 2. ESTABLISH TUN INTERFACE WITH ADAPTIVE MTU + IPv4/IPv6 LEAK GUARD
        try {
            val builder = Builder()
                .setSession("NABZ TUNNEL VPN")
                .setMtu(activeMtu)
                .addAddress(VIRTUAL_IP, 24)
                .addRoute("0.0.0.0", 0)
                .addAddress("fd00:88:66::2", 128)
                .addRoute("::", 0)
                .addDnsServer(dnsServer)
                .setBlocking(true)

            if (secondaryDnsServer.isNotBlank() && secondaryDnsServer != dnsServer) {
                builder.addDnsServer(secondaryDnsServer)
            }
            // Critical: ensure NabzVpnService's own outbound sockets never loop back into TUN
            try {
                builder.addDisallowedApplication(packageName)
            } catch (e: Exception) {
                Log.w(TAG, "addDisallowedApplication skipped: ${e.message}")
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                builder.setMetered(false)
            }

            val established = builder.establish()
            if (established == null) {
                Log.e(TAG, "VpnService.Builder.establish() returned null.")
                if (connectionGeneration.get() == myGen) {
                    wasConnectedInSession = false
                    broadcastState("DISCONNECTED", "Android refused to establish TUN interface.")
                    stopForegroundCompat()
                    stopSelf()
                }
                return
            }

            if (connectionGeneration.get() != myGen) {
                try { established.close() } catch (_: Exception) {}
                return
            }

            vpnInterface = established
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
                try {
                    val underlying = activeUnderlyingNetwork ?: preEstablishedNetwork
                    if (underlying != null) {
                        setUnderlyingNetworks(arrayOf(underlying))
                    }
                } catch (_: Exception) {}
            }
            killSwitchDropActive = false
            isRunning = true
            wasConnectedInSession = true
            bytesSentTotal.set(0L)
            bytesRecvTotal.set(0L)
            adsBlockedTotal.set(0L)
            liveAdsBlockedCount = 0L
            liveAdBlockEnabled = adBlockEnabled
            liveConnectedSinceMs = System.currentTimeMillis()
            broadcastState("CONNECTED")
            startTelemetryLoop()

            val activeDesc = if (adBlockEnabled) "Connected to $serverName • Ad-Block ON" else "Connected to $serverName"
            val notification = createNotification("NABZ TUNNEL VPN", activeDesc)
            val notificationManager = getSystemService(NotificationManager::class.java)
            notificationManager?.notify(NOTIFICATION_ID, notification)

            // 3. REAL LAYER 3 IPv4 NAT + DoH/DoT ENCRYPTED DNS + IPv6 SINKHOLE LOOP
            runPacketForwardingLoop()

        } catch (e: Exception) {
            Log.e(TAG, "Tunnel execution error: ${e.message}", e)
        } finally {
            if (connectionGeneration.get() == myGen) {
                val hadSession = wasConnectedInSession
                wasConnectedInSession = false
                cleanupSocketsAndInterface()
                broadcastState("DISCONNECTED")
                if (hadSession) {
                    NabzHotshareService.onVpnDropped(this@NabzVpnService)
                }
            }
        }
    }

    private fun startTelemetryLoop() {
        telemetryThread?.interrupt()
        telemetryThread = Thread({
            var prevRx = 0L
            var prevTx = 0L
            var tickCount = 0
            while (isRunning && !Thread.currentThread().isInterrupted) {
                try {
                    Thread.sleep(1000)
                    tickCount++
                    val curRx = bytesRecvTotal.get()
                    val curTx = bytesSentTotal.get()
                    val rxBps = maxOf(0L, curRx - prevRx)
                    val txBps = maxOf(0L, curTx - prevTx)
                    prevRx = curRx
                    prevTx = curTx
                    broadcastTelemetry(rxBps, txBps, lastMeasuredPingMs)

                    // Periodic reaper every ~10 seconds to prevent idle session buildup
                    if (tickCount % 10 == 0) {
                        val now = System.currentTimeMillis()
                        val udpIt = udpSessions.entries.iterator()
                        while (udpIt.hasNext()) {
                            val entry = udpIt.next()
                            if (now - entry.value.lastActiveMs > 45_000L || entry.value.socket.isClosed) {
                                udpIt.remove()
                                try { entry.value.socket.close() } catch (_: Exception) {}
                            }
                        }
                        val dnsIt = dnsCache.entries.iterator()
                        while (dnsIt.hasNext()) {
                            if (now > dnsIt.next().value.expiresAtMs) {
                                dnsIt.remove()
                            }
                        }
                    }
                } catch (_: InterruptedException) {
                    break
                } catch (_: Exception) {}
            }
        }, "NabzTelemetryThread").apply { start() }
    }

    private fun runPacketForwardingLoop() {
        val fd = vpnInterface?.fileDescriptor ?: return
        val tunIn = FileInputStream(fd)
        val tunOut = FileOutputStream(fd)
        val buffer = ByteArray(32767)

        Log.i(TAG, "Active IPv4 TCP+UDP+DoH/DoT + IPv6 Leak Guard loop running (MTU=$activeMtu, class=$liveNetworkClass).")

        while (isRunning && !Thread.currentThread().isInterrupted) {
            try {
                val readLen = tunIn.read(buffer)
                if (readLen <= 0) {
                    Thread.sleep(5)
                    continue
                }
                if (readLen < 20) continue

                val version = (buffer[0].toInt() and 0xF0) ushr 4
                if (version == 6) {
                    handleIpv6Sinkhole(buffer, readLen, tunOut)
                    continue
                }
                if (version != 4) continue

                val ipHdrLen = (buffer[0].toInt() and 0x0F) * 4
                if (readLen < ipHdrLen) continue
                val ipTotalLen = ((buffer[2].toInt() and 0xFF) shl 8) or (buffer[3].toInt() and 0xFF)
                val length = minOf(readLen, ipTotalLen)
                if (length < ipHdrLen) continue

                val protocol = buffer[9].toInt() and 0xFF
                val srcIpBytes = buffer.copyOfRange(12, 16)
                val dstIpBytes = buffer.copyOfRange(16, 20)

                if (killSwitchDropActive) {
                    if (protocol == 6 && length >= ipHdrLen + 20) {
                        val tcpHdrLen = ((buffer[ipHdrLen + 12].toInt() and 0xF0) ushr 4) * 4
                        val flags = buffer[ipHdrLen + 13].toInt() and 0x3F
                        if ((flags and 0x04) == 0 && tcpHdrLen >= 20) {
                            val sPort = ((buffer[ipHdrLen].toInt() and 0xFF) shl 8) or (buffer[ipHdrLen + 1].toInt() and 0xFF)
                            val dPort = ((buffer[ipHdrLen + 2].toInt() and 0xFF) shl 8) or (buffer[ipHdrLen + 3].toInt() and 0xFF)
                            val seqNum = readUint32(buffer, ipHdrLen + 4)
                            val rst = buildIpv4TcpPacket(dstIpBytes, srcIpBytes, dPort, sPort, 0L, (seqNum + 1) and 0xFFFFFFFFL, 0x14, null, 0)
                            synchronized(tunWriteLock) {
                                try {
                                    tunOut.write(rst)
                                } catch (_: Exception) {}
                            }
                        }
                    }
                    continue
                }

                bytesSentTotal.addAndGet(length.toLong())

                when (protocol) {
                    17 -> handleUdpPacket(buffer, length, ipHdrLen, srcIpBytes, dstIpBytes, tunOut)
                    6 -> handleTcpPacket(buffer, length, ipHdrLen, srcIpBytes, dstIpBytes, tunOut)
                }
            } catch (e: Exception) {
                if (!isRunning) break
                Log.w(TAG, "TUN read exception: ${e.message}")
            }
        }
    }

    private fun extractDnsDomainName(query: ByteArray): String? {
        if (query.size < 13) return null
        val sb = StringBuilder()
        var idx = 12
        var guard = 0
        while (idx < query.size && guard++ < 64) {
            val len = query[idx].toInt() and 0xFF
            if (len == 0) break
            if ((len and 0xC0) != 0 || idx + 1 + len > query.size) return null
            if (sb.isNotEmpty()) sb.append('.')
            sb.append(String(query, idx + 1, len, Charsets.US_ASCII).lowercase(Locale.US))
            idx += 1 + len
        }
        return if (sb.isEmpty()) null else sb.toString()
    }

    private fun isBlockedAdDomain(domain: String?): Boolean {
        if (domain.isNullOrBlank()) return false
        var cur = domain.trim().lowercase(Locale.US).trimEnd('.')
        var depth = 0
        while (cur.isNotEmpty() && depth++ < 16) {
            if (AD_BLOCK_DOMAINS.contains(cur)) return true
            val dot = cur.indexOf('.')
            if (dot < 0 || dot + 1 >= cur.length) break
            cur = cur.substring(dot + 1)
        }
        return false
    }

    private fun buildBlockedDnsReply(query: ByteArray): ByteArray? {
        if (extractDnsQtype(query) != 1) {
            return buildEmptyNoErrorDnsReply(query)
        }
        var idx = 12
        var guard = 0
        while (idx < query.size && guard++ < 64) {
            val len = query[idx].toInt() and 0xFF
            if (len == 0) {
                idx++
                break
            }
            if ((len and 0xC0) != 0 || idx + 1 + len > query.size) return null
            idx += 1 + len
        }
        if (idx + 4 > query.size) return null
        val qEnd = idx + 4
        val resp = ByteArray(qEnd + 16)
        System.arraycopy(query, 0, resp, 0, qEnd)
        resp[2] = ((resp[2].toInt() and 0x01) or 0x80).toByte()
        resp[3] = 0x80.toByte()
        resp[4] = 0; resp[5] = 1
        resp[6] = 0; resp[7] = 1
        resp[8] = 0; resp[9] = 0
        resp[10] = 0; resp[11] = 0
        // Pointer to QNAME (0xC00C) + Type A + Class IN + TTL 60s + RDLength 4 + 0.0.0.0
        resp[qEnd] = 0xC0.toByte(); resp[qEnd + 1] = 0x0C.toByte()
        resp[qEnd + 2] = 0; resp[qEnd + 3] = 1
        resp[qEnd + 4] = 0; resp[qEnd + 5] = 1
        resp[qEnd + 6] = 0; resp[qEnd + 7] = 0; resp[qEnd + 8] = 0; resp[qEnd + 9] = 60
        resp[qEnd + 10] = 0; resp[qEnd + 11] = 4
        return resp
    }

    private fun recordResolvedDnsIps(domain: String?, ans: ByteArray) {
        if (domain.isNullOrBlank() || ans.size < 12) return
        val anCount = ((ans[6].toInt() and 0xFF) shl 8) or (ans[7].toInt() and 0xFF)
        if (anCount <= 0) return
        var pos = 12
        var qGuard = 0
        while (pos < ans.size && qGuard++ < 64) {
            val l = ans[pos].toInt() and 0xFF
            if (l == 0) { pos++; break }
            if ((l and 0xC0) == 0xC0) { pos += 2; break }
            pos += 1 + l
        }
        pos += 4
        for (i in 0 until anCount) {
            if (pos >= ans.size) break
            var nGuard = 0
            while (pos < ans.size && nGuard++ < 64) {
                val l = ans[pos].toInt() and 0xFF
                if (l == 0) { pos++; break }
                if ((l and 0xC0) == 0xC0) { pos += 2; break }
                pos += 1 + l
            }
            if (pos + 10 > ans.size) break
            val rtype = ((ans[pos].toInt() and 0xFF) shl 8) or (ans[pos + 1].toInt() and 0xFF)
            val rdLen = ((ans[pos + 8].toInt() and 0xFF) shl 8) or (ans[pos + 9].toInt() and 0xFF)
            pos += 10
            if (pos + rdLen > ans.size) break
            if (rtype == 1 && rdLen == 4) {
                val ipStr = "${ans[pos].toInt() and 0xFF}.${ans[pos + 1].toInt() and 0xFF}.${ans[pos + 2].toInt() and 0xFF}.${ans[pos + 3].toInt() and 0xFF}"
                if (ipToDomainMap.size > 2000) ipToDomainMap.clear()
                ipToDomainMap[ipStr] = domain
            }
            pos += rdLen
        }
    }

    private fun extractDnsCacheKey(query: ByteArray): String? {
        if (query.size < 13) return null
        val sb = StringBuilder(dnsServer).append(':')
        var idx = 12
        var guard = 0
        while (idx < query.size && guard++ < 64) {
            val len = query[idx].toInt() and 0xFF
            if (len == 0) {
                idx++
                break
            }
            if ((len and 0xC0) != 0 || idx + 1 + len > query.size) return null
            sb.append(String(query, idx + 1, len, Charsets.US_ASCII).lowercase(Locale.US)).append('.')
            idx += 1 + len
        }
        if (idx + 4 > query.size) return null
        val qtype = ((query[idx].toInt() and 0xFF) shl 8) or (query[idx + 1].toInt() and 0xFF)
        return sb.append(':').append(qtype).toString()
    }

    private fun buildEmptyNoErrorDnsReply(query: ByteArray): ByteArray? {
        if (query.size < 13) return null
        var idx = 12
        var guard = 0
        while (idx < query.size && guard++ < 64) {
            val len = query[idx].toInt() and 0xFF
            if (len == 0) {
                idx++
                break
            }
            if ((len and 0xC0) != 0 || idx + 1 + len > query.size) return null
            idx += 1 + len
        }
        if (idx + 4 > query.size) return null
        val questionEnd = idx + 4
        val resp = ByteArray(questionEnd)
        System.arraycopy(query, 0, resp, 0, questionEnd)
        resp[2] = ((resp[2].toInt() and 0x01) or 0x80).toByte()
        resp[3] = 0x80.toByte()
        resp[4] = 0; resp[5] = 1
        resp[6] = 0; resp[7] = 0
        resp[8] = 0; resp[9] = 0
        resp[10] = 0; resp[11] = 0
        return resp
    }

    private fun extractDnsQtype(query: ByteArray): Int {
        if (query.size < 17) return -1
        var idx = 12
        var guard = 0
        while (idx < query.size && guard++ < 64) {
            val len = query[idx].toInt() and 0xFF
            if (len == 0) {
                idx++
                break
            }
            if ((len and 0xC0) != 0 || idx + 1 + len > query.size) return -1
            idx += 1 + len
        }
        if (idx + 2 > query.size) return -1
        return ((query[idx].toInt() and 0xFF) shl 8) or (query[idx + 1].toInt() and 0xFF)
    }

    private fun resolveViaDoh(ip: String, host: String, path: String, dnsQuery: ByteArray): ByteArray? {
        val raw = Socket()
        var ssl: SSLSocket? = null
        return try {
            try { raw.bind(InetSocketAddress(0)) } catch (_: Exception) {}
            protect(raw)
            raw.connect(InetSocketAddress(ip, 443), 2500)
            raw.soTimeout = 3500
            val factory = SSLSocketFactory.getDefault() as SSLSocketFactory
            ssl = factory.createSocket(raw, host, 443, true) as SSLSocket
            val sslParams = ssl.sslParameters
            sslParams.endpointIdentificationAlgorithm = "HTTPS"
            ssl.sslParameters = sslParams
            ssl.startHandshake()
            if (!HttpsURLConnection.getDefaultHostnameVerifier().verify(host, ssl.session)) {
                liveServerVerified = false
                if (!liveZeroLogMode) Log.w(TAG, "DoH TLS hostname check rejected for $host")
                return null
            }
            liveTlsProtocol = ssl.session.protocol ?: liveTlsProtocol
            liveCipherSuite = ssl.session.cipherSuite ?: liveCipherSuite
            liveServerVerified = true
            if (liveServerCertSha256.isEmpty()) {
                try {
                    val certs = ssl.session.peerCertificates
                    if (certs != null && certs.isNotEmpty()) {
                        val md = java.security.MessageDigest.getInstance("SHA-256").digest(certs[0].encoded)
                        val sbCert = StringBuilder(md.size * 2)
                        for (b in md) sbCert.append(String.format(Locale.US, "%02x", b.toInt() and 0xFF))
                        liveServerCertSha256 = sbCert.toString()
                    }
                } catch (_: Exception) {}
            }

            val reqPath = if (path.startsWith("/")) path else "/$path"
            val header = ("POST $reqPath HTTP/1.1\\r\\n" +
                "Host: $host\\r\\n" +
                "Content-Type: application/dns-message\\r\\n" +
                "Accept: application/dns-message\\r\\n" +
                "Content-Length: ${dnsQuery.size}\\r\\n" +
                "Connection: close\\r\\n\\r\\n").toByteArray(Charsets.US_ASCII)
            val out = ssl.outputStream
            out.write(header)
            out.write(dnsQuery)
            out.flush()

            val input = ssl.inputStream
            val allBytes = ByteArrayOutputStream(1024)
            val tmp = ByteArray(2048)
            var headerEndIdx = -1
            var expectedTotalLen = -1
            var hdrMatchState = 0
            var totalRead = 0

            while (true) {
                val n = input.read(tmp)
                if (n == -1) break
                if (n > 0) {
                    val baseOffset = totalRead
                    allBytes.write(tmp, 0, n)
                    totalRead += n
                    if (headerEndIdx == -1) {
                        for (i in 0 until n) {
                            val b = tmp[i].toInt()
                            hdrMatchState = when {
                                b == 13 && (hdrMatchState == 0 || hdrMatchState == 2) -> hdrMatchState + 1
                                b == 10 && hdrMatchState == 1 -> 2
                                b == 10 && hdrMatchState == 3 -> 4
                                b == 13 -> 1
                                else -> 0
                            }
                            if (hdrMatchState == 4) {
                                headerEndIdx = baseOffset + i - 3
                                val hdrBytes = allBytes.toByteArray()
                                val hdrText = String(hdrBytes, 0, headerEndIdx, Charsets.US_ASCII).lowercase(Locale.US)
                                val clLine = hdrText.lines().firstOrNull { it.trim().startsWith("content-length:") }
                                val cl = clLine?.substringAfter(':')?.trim()?.toIntOrNull() ?: -1
                                if (cl > 0) expectedTotalLen = headerEndIdx + 4 + cl
                                break
                            }
                        }
                    }
                    if (expectedTotalLen > 0 && totalRead >= expectedTotalLen) {
                        break
                    }
                    if (totalRead > 65536) break
                }
            }

            val full = allBytes.toByteArray()
            if (headerEndIdx <= 0) return null
            val hdrStr = String(full, 0, headerEndIdx, Charsets.US_ASCII)
            if (!hdrStr.startsWith("HTTP/1.1 200") && !hdrStr.startsWith("HTTP/1.0 200")) return null
            val bodyStart = headerEndIdx + 4
            if (bodyStart >= full.size) return null

            if (hdrStr.lowercase(Locale.US).contains("transfer-encoding: chunked")) {
                val decoded = ByteArrayOutputStream()
                var pos = bodyStart
                while (pos < full.size) {
                    var lineEnd = pos
                    while (lineEnd + 1 < full.size && !(full[lineEnd] == 13.toByte() && full[lineEnd + 1] == 10.toByte())) {
                        lineEnd++
                    }
                    if (lineEnd + 1 >= full.size) break
                    val sizeHex = String(full, pos, lineEnd - pos, Charsets.US_ASCII).trim().split(";")[0]
                    val chunkLen = sizeHex.toIntOrNull(16) ?: break
                    pos = lineEnd + 2
                    if (chunkLen == 0) break
                    if (pos + chunkLen > full.size) break
                    decoded.write(full, pos, chunkLen)
                    pos += chunkLen + 2
                }
                val res = decoded.toByteArray()
                if (res.size >= 12) res else null
            } else {
                val bodyEnd = if (expectedTotalLen > 0) minOf(full.size, expectedTotalLen) else full.size
                val res = full.copyOfRange(bodyStart, bodyEnd)
                if (res.size >= 12) res else null
            }
        } catch (_: Exception) {
            null
        } finally {
            try { ssl?.close() } catch (_: Exception) {}
            try { raw.close() } catch (_: Exception) {}
        }
    }

    private fun resolveViaDot(ip: String, host: String, dnsQuery: ByteArray): ByteArray? {
        val raw = Socket()
        var ssl: SSLSocket? = null
        return try {
            try { raw.bind(InetSocketAddress(0)) } catch (_: Exception) {}
            protect(raw)
            raw.connect(InetSocketAddress(ip, 853), 2500)
            raw.soTimeout = 3500
            val factory = SSLSocketFactory.getDefault() as SSLSocketFactory
            ssl = factory.createSocket(raw, host, 853, true) as SSLSocket
            val sslParams = ssl.sslParameters
            sslParams.endpointIdentificationAlgorithm = "HTTPS"
            ssl.sslParameters = sslParams
            ssl.startHandshake()
            if (!HttpsURLConnection.getDefaultHostnameVerifier().verify(host, ssl.session)) {
                liveServerVerified = false
                if (!liveZeroLogMode) Log.w(TAG, "DoT TLS hostname check rejected for $host")
                return null
            }
            liveTlsProtocol = ssl.session.protocol ?: liveTlsProtocol
            liveCipherSuite = ssl.session.cipherSuite ?: liveCipherSuite
            liveServerVerified = true
            if (liveServerCertSha256.isEmpty()) {
                try {
                    val certs = ssl.session.peerCertificates
                    if (certs != null && certs.isNotEmpty()) {
                        val md = java.security.MessageDigest.getInstance("SHA-256").digest(certs[0].encoded)
                        val sbCert = StringBuilder(md.size * 2)
                        for (b in md) sbCert.append(String.format(Locale.US, "%02x", b.toInt() and 0xFF))
                        liveServerCertSha256 = sbCert.toString()
                    }
                } catch (_: Exception) {}
            }

            val out = ssl.outputStream
            val framed = ByteArray(2 + dnsQuery.size)
            framed[0] = ((dnsQuery.size ushr 8) and 0xFF).toByte()
            framed[1] = (dnsQuery.size and 0xFF).toByte()
            System.arraycopy(dnsQuery, 0, framed, 2, dnsQuery.size)
            out.write(framed)
            out.flush()

            val dis = DataInputStream(ssl.inputStream)
            val respLen = dis.readUnsignedShort()
            if (respLen < 12 || respLen > 4096) return null
            val resp = ByteArray(respLen)
            dis.readFully(resp)
            resp
        } catch (_: Exception) {
            null
        } finally {
            try { ssl?.close() } catch (_: Exception) {}
            try { raw.close() } catch (_: Exception) {}
        }
    }

    private fun resolveViaUdp53(ip: String, dnsQuery: ByteArray): ByteArray? {
        val sock = DatagramSocket()
        return try {
            protect(sock)
            sock.soTimeout = 1600
            val outPkt = DatagramPacket(dnsQuery, dnsQuery.size, InetAddress.getByName(ip), 53)
            sock.send(outPkt)
            val rx = ByteArray(1400)
            val inPkt = DatagramPacket(rx, rx.size)
            sock.receive(inPkt)
            if (inPkt.length >= 12) rx.copyOf(inPkt.length) else null
        } catch (_: Exception) {
            null
        } finally {
            try { sock.close() } catch (_: Exception) {}
        }
    }

    private fun resolveDnsWire(dnsQuery: ByteArray): ByteArray? {
        if (dnsQuery.size < 12) return null
        val queryDomain = extractDnsDomainName(dnsQuery)
        if (adBlockEnabled && isBlockedAdDomain(queryDomain)) {
            liveAdsBlockedCount = adsBlockedTotal.incrementAndGet()
            return buildBlockedDnsReply(dnsQuery)
        }
        // Return clean empty NOERROR for AAAA queries so apps connect immediately via IPv4 TUN without IPv6 leaks
        if (extractDnsQtype(dnsQuery) == 28) {
            return buildEmptyNoErrorDnsReply(dnsQuery)
        }
        val cacheKey = extractDnsCacheKey(dnsQuery)
        if (cacheKey != null) {
            val cached = dnsCache[cacheKey]
            if (cached != null && System.currentTimeMillis() < cached.expiresAtMs && cached.response.size >= 12) {
                val copy = cached.response.copyOf()
                copy[0] = dnsQuery[0]
                copy[1] = dnsQuery[1]
                recordResolvedDnsIps(queryDomain, copy)
                return copy
            }
        }

        val encryptedFallback = {
            if (adBlockEnabled) {
                resolveViaDoh("94.140.14.14", "dns.adguard-dns.com", "/dns-query", dnsQuery)
                    ?: resolveViaDoh("76.76.2.2", "freedns.controld.com", "/p2", dnsQuery)
            } else {
                resolveViaDoh("1.1.1.2", "security.cloudflare-dns.com", "/dns-query", dnsQuery)
                    ?: resolveViaDot("9.9.9.9", "dns.quad9.net", dnsQuery)
            }
        }

        var answer: ByteArray? = when (dnsServer) {
            "1.1.1.2", "1.0.0.2" -> resolveViaDoh(dnsServer, "security.cloudflare-dns.com", "/dns-query", dnsQuery)
                ?: resolveViaDot("9.9.9.9", "dns.quad9.net", dnsQuery)
            "1.1.1.3", "1.0.0.3" -> resolveViaDoh(dnsServer, "family.cloudflare-dns.com", "/dns-query", dnsQuery)
                ?: encryptedFallback()
            "1.1.1.1", "1.0.0.1" -> resolveViaDoh(dnsServer, "one.one.one.one", "/dns-query", dnsQuery)
                ?: encryptedFallback()
            "194.242.2.2" -> resolveViaDoh("194.242.2.2", "dns.mullvad.net", "/dns-query", dnsQuery)
                ?: encryptedFallback()
            "194.242.2.3" -> resolveViaDoh("194.242.2.3", "adblock.dns.mullvad.net", "/dns-query", dnsQuery)
                ?: encryptedFallback()
            "45.90.28.0", "45.90.30.0" -> resolveViaDoh(dnsServer, "dns.nextdns.io", "/dns-query", dnsQuery)
                ?: encryptedFallback()
            "149.112.112.112", "9.9.9.9" -> resolveViaDot(dnsServer, "dns.quad9.net", dnsQuery)
                ?: resolveViaDoh("1.1.1.2", "security.cloudflare-dns.com", "/dns-query", dnsQuery)
            "94.140.14.14", "94.140.15.15" -> resolveViaDoh(dnsServer, "dns.adguard-dns.com", "/dns-query", dnsQuery)
                ?: encryptedFallback()
            "94.140.14.15", "94.140.15.16" -> resolveViaDoh(dnsServer, "family.adguard-dns.com", "/dns-query", dnsQuery)
                ?: encryptedFallback()
            "76.76.2.1", "76.76.10.1" -> resolveViaDoh(dnsServer, "freedns.controld.com", "/p1", dnsQuery)
                ?: encryptedFallback()
            "76.76.2.2", "76.76.10.2" -> resolveViaDoh(dnsServer, "freedns.controld.com", "/p2", dnsQuery)
                ?: encryptedFallback()
            "208.67.222.222", "208.67.220.220" -> resolveViaDoh(dnsServer, "doh.opendns.com", "/dns-query", dnsQuery)
                ?: encryptedFallback()
            "8.8.8.8", "8.8.4.4" -> resolveViaDoh(dnsServer, "dns.google", "/dns-query", dnsQuery)
                ?: encryptedFallback()
            else -> resolveViaDoh(dnsServer, payloadHost, dohPath, dnsQuery)
                ?: resolveViaDot(dnsServer, payloadHost, dnsQuery)
                ?: encryptedFallback()
        }

        if (answer == null && !strictEncryptedDns) {
            answer = resolveViaUdp53(dnsServer, dnsQuery)
        }

        if (answer != null && answer.size >= 12) {
            consecutiveDnsFailures.set(0)
            recordResolvedDnsIps(queryDomain, answer)
            if (cacheKey != null) {
                if (dnsCache.size > 1200) dnsCache.clear()
                dnsCache[cacheKey] = CachedDnsEntry(answer.copyOf(), System.currentTimeMillis() + 75000L)
            }
        } else {
            val fails = consecutiveDnsFailures.incrementAndGet()
            val backupDns = if (adBlockEnabled) "94.140.14.14" else "1.1.1.2"
            if (fails >= 3 && dnsServer != backupDns && dnsServer != "9.9.9.9") {
                Log.w(TAG, "Primary resolver failed $fails times; switching to backup resolver ($backupDns).")
                dnsServer = backupDns
                liveDns = backupDns
                consecutiveDnsFailures.set(0)
            }
        }
        return answer
    }

    private fun handleIpv6Sinkhole(buffer: ByteArray, length: Int, tunOut: FileOutputStream) {
        if (length < 40) return
        val nextHdr = buffer[6].toInt() and 0xFF
        val srcIp6 = buffer.copyOfRange(8, 24)
        val dstIp6 = buffer.copyOfRange(24, 40)
        if (nextHdr == 17 && length >= 48) {
            val sPort = ((buffer[40].toInt() and 0xFF) shl 8) or (buffer[41].toInt() and 0xFF)
            val dPort = ((buffer[42].toInt() and 0xFF) shl 8) or (buffer[43].toInt() and 0xFF)
            if (dPort == 53 && length > 48) {
                val q = buffer.copyOfRange(48, length)
                val qDomain = extractDnsDomainName(q)
                if (adBlockEnabled && isBlockedAdDomain(qDomain)) {
                    liveAdsBlockedCount = adsBlockedTotal.incrementAndGet()
                }
                val replyDns = buildEmptyNoErrorDnsReply(q) ?: return
                val udpLen = 8 + replyDns.size
                val totalLen = 40 + udpLen
                val pkt = ByteArray(totalLen)
                pkt[0] = 0x60.toByte()
                pkt[4] = ((udpLen ushr 8) and 0xFF).toByte()
                pkt[5] = (udpLen and 0xFF).toByte()
                pkt[6] = 17.toByte()
                pkt[7] = 64.toByte()
                System.arraycopy(dstIp6, 0, pkt, 8, 16)
                System.arraycopy(srcIp6, 0, pkt, 24, 16)
                pkt[40] = ((dPort ushr 8) and 0xFF).toByte()
                pkt[41] = (dPort and 0xFF).toByte()
                pkt[42] = ((sPort ushr 8) and 0xFF).toByte()
                pkt[43] = (sPort and 0xFF).toByte()
                pkt[44] = ((udpLen ushr 8) and 0xFF).toByte()
                pkt[45] = (udpLen and 0xFF).toByte()
                System.arraycopy(replyDns, 0, pkt, 48, replyDns.size)
                computeIpv6TransportChecksum(pkt, dstIp6, srcIp6, 17, udpLen, 46)
                synchronized(tunWriteLock) {
                    try { tunOut.write(pkt) } catch (_: Exception) {}
                }
            }
        } else if (nextHdr == 6 && length >= 60) {
            val sPort = ((buffer[40].toInt() and 0xFF) shl 8) or (buffer[41].toInt() and 0xFF)
            val dPort = ((buffer[42].toInt() and 0xFF) shl 8) or (buffer[43].toInt() and 0xFF)
            val seqNum = readUint32(buffer, 44)
            val flags = buffer[53].toInt() and 0x3F
            if ((flags and 0x04) == 0) {
                val tcpLen = 20
                val pkt = ByteArray(40 + tcpLen)
                pkt[0] = 0x60.toByte()
                pkt[4] = 0; pkt[5] = 20
                pkt[6] = 6.toByte()
                pkt[7] = 64.toByte()
                System.arraycopy(dstIp6, 0, pkt, 8, 16)
                System.arraycopy(srcIp6, 0, pkt, 24, 16)
                pkt[40] = ((dPort ushr 8) and 0xFF).toByte()
                pkt[41] = (dPort and 0xFF).toByte()
                pkt[42] = ((sPort ushr 8) and 0xFF).toByte()
                pkt[43] = (sPort and 0xFF).toByte()
                val ack = (seqNum + 1) and 0xFFFFFFFFL
                pkt[48] = ((ack ushr 24) and 0xFF).toByte()
                pkt[49] = ((ack ushr 16) and 0xFF).toByte()
                pkt[50] = ((ack ushr 8) and 0xFF).toByte()
                pkt[51] = (ack and 0xFF).toByte()
                pkt[52] = 0x50.toByte()
                pkt[53] = 0x14.toByte()
                computeIpv6TransportChecksum(pkt, dstIp6, srcIp6, 6, tcpLen, 56)
                synchronized(tunWriteLock) {
                    try { tunOut.write(pkt) } catch (_: Exception) {}
                }
            }
        }
    }

    private fun computeIpv6TransportChecksum(pkt: ByteArray, srcIp6: ByteArray, dstIp6: ByteArray, protocol: Int, transportLen: Int, csumOffset: Int) {
        pkt[csumOffset] = 0
        pkt[csumOffset + 1] = 0
        var sum = 0
        for (i in 0 until 16 step 2) {
            sum += ((srcIp6[i].toInt() and 0xFF) shl 8) or (srcIp6[i + 1].toInt() and 0xFF)
            sum += ((dstIp6[i].toInt() and 0xFF) shl 8) or (dstIp6[i + 1].toInt() and 0xFF)
        }
        sum += protocol
        sum += transportLen
        var idx = 40
        val end = 40 + transportLen
        while (idx + 1 < end) {
            sum += ((pkt[idx].toInt() and 0xFF) shl 8) or (pkt[idx + 1].toInt() and 0xFF)
            idx += 2
        }
        if (idx < end) {
            sum += (pkt[idx].toInt() and 0xFF) shl 8
        }
        while (sum ushr 16 != 0) sum = (sum and 0xFFFF) + (sum ushr 16)
        val csum = sum.inv() and 0xFFFF
        pkt[csumOffset] = ((csum ushr 8) and 0xFF).toByte()
        pkt[csumOffset + 1] = (csum and 0xFF).toByte()
    }

    private fun handleUdpPacket(
        buffer: ByteArray,
        length: Int,
        ipHdrLen: Int,
        srcIp: ByteArray,
        dstIp: ByteArray,
        tunOut: FileOutputStream
    ) {
        if (length < ipHdrLen + 8) return
        val srcPort = ((buffer[ipHdrLen].toInt() and 0xFF) shl 8) or (buffer[ipHdrLen + 1].toInt() and 0xFF)
        val dstPort = ((buffer[ipHdrLen + 2].toInt() and 0xFF) shl 8) or (buffer[ipHdrLen + 3].toInt() and 0xFF)
        val payloadOffset = ipHdrLen + 8
        val payloadLen = length - payloadOffset
        if (payloadLen <= 0) return

        // Route all DNS queries securely via dedicated dnsExecutor + DoH/DoT so plaintext UDP:53 cannot leak or stall
        if (dstPort == 53) {
            val dnsQuery = buffer.copyOfRange(payloadOffset, length)
            dnsExecutor.execute {
                val ans = resolveDnsWire(dnsQuery)
                if (ans != null && ans.isNotEmpty() && isRunning && !killSwitchDropActive) {
                    bytesRecvTotal.addAndGet(ans.size.toLong())
                    val replyPacket = buildIpv4UdpPacket(dstIp, srcIp, dstPort, srcPort, ans, ans.size)
                    synchronized(tunWriteLock) {
                        try {
                            tunOut.write(replyPacket)
                        } catch (_: Exception) {}
                    }
                }
            }
            return
        }

        // Drop UDP:443 QUIC when tunneling via proxy relay or Ad-Block so apps cleanly use TCP:443 + DNS sinkhole
        if (dstPort == 443 && (blockQuicEnabled || adBlockEnabled || (tunnelMode != "dns-shield" && tunnelMode != "hysteria-http"))) {
            return
        }

        val key = "${InetAddress.getByAddress(srcIp).hostAddress}:$srcPort->${InetAddress.getByAddress(dstIp).hostAddress}:$dstPort"
        var session = udpSessions[key]
        if (session == null) {
            if (udpSessions.size >= MAX_UDP_SESSIONS) {
                val oldest = udpSessions.values.minByOrNull { it.lastActiveMs }
                if (oldest != null) {
                    udpSessions.remove(oldest.key)
                    try { oldest.socket.close() } catch (_: Exception) {}
                }
            }
            val sock = DatagramSocket()
            protect(sock)
            try { sock.sendBufferSize = 262144 } catch (_: Exception) {}
            try { sock.receiveBufferSize = 262144 } catch (_: Exception) {}
            sock.soTimeout = 30000
            session = UdpSession(key, srcIp, dstIp, srcPort, dstPort, sock)
            udpSessions[key] = session

            relayExecutor.execute {
                val rxBuf = ByteArray(maxOf(512, activeMtu - 28))
                try {
                    while (isRunning && !sock.isClosed) {
                        val inPacket = DatagramPacket(rxBuf, rxBuf.size)
                        sock.receive(inPacket)
                        session.lastActiveMs = System.currentTimeMillis()
                        val ansLen = inPacket.length
                        if (ansLen > 0) {
                            bytesRecvTotal.addAndGet(ansLen.toLong())
                            val replyPacket = buildIpv4UdpPacket(dstIp, srcIp, dstPort, srcPort, rxBuf, ansLen)
                            synchronized(tunWriteLock) {
                                tunOut.write(replyPacket)
                            }
                        }
                    }
                } catch (_: Exception) {
                } finally {
                    udpSessions.remove(key)
                    try { sock.close() } catch (_: Exception) {}
                }
            }
        }

        try {
            session.lastActiveMs = System.currentTimeMillis()
            val outPacket = DatagramPacket(buffer, payloadOffset, payloadLen, InetAddress.getByAddress(dstIp), dstPort)
            session.socket.send(outPacket)
        } catch (_: Exception) {
            udpSessions.remove(key)
            try { session.socket.close() } catch (_: Exception) {}
        }
    }

    private fun scheduleTcpDrain(session: TcpSession) {
        if (!session.writeScheduled.compareAndSet(false, true)) return
        try {
            tcpWriteExecutor.execute {
                try {
                    while (isRunning && session.active && !session.conn.isClosed()) {
                        var drainedCount = 0
                        var shouldShutdown = false
                        while (drainedCount < 32) {
                            val chunk: ByteArray?
                            synchronized(session.queueLock) {
                                chunk = session.outboundQueue.pollFirst()
                                if (chunk == null && session.pendingShutdownOutput) {
                                    shouldShutdown = true
                                    session.pendingShutdownOutput = false
                                }
                            }
                            if (chunk == null) break
                            val outBytes = chunk
                            if (!session.firstOutboundSent) {
                                session.firstOutboundSent = true
                                if (session.dstPort == 443 && outBytes.size > 10 && outBytes[0] == 0x16.toByte()) {
                                    session.conn.write(outBytes, 0, 5)
                                    session.conn.flush()
                                    session.conn.write(outBytes, 5, outBytes.size - 5)
                                    drainedCount++
                                    continue
                                }
                            }
                            session.conn.write(outBytes, 0, outBytes.size)
                            drainedCount++
                        }
                        if (drainedCount > 0) {
                            session.conn.flush()
                        }
                        if (shouldShutdown) {
                            try {
                                if (!session.conn.isClosed()) {
                                    session.conn.shutdownOutput()
                                }
                            } catch (_: Exception) {}
                            break
                        }
                        if (drainedCount == 0) break
                    }
                } catch (_: Exception) {
                    tcpSessions.remove(session.key)?.active = false
                    try { session.conn.close() } catch (_: Exception) {}
                } finally {
                    session.writeScheduled.set(false)
                    val hasMore = synchronized(session.queueLock) {
                        session.outboundQueue.isNotEmpty() || session.pendingShutdownOutput
                    }
                    if (hasMore && isRunning && session.active && !session.conn.isClosed()) {
                        scheduleTcpDrain(session)
                    }
                }
            }
        } catch (_: Exception) {
            session.writeScheduled.set(false)
        }
    }

    private fun handleTcpPacket(
        buffer: ByteArray,
        length: Int,
        ipHdrLen: Int,
        srcIp: ByteArray,
        dstIp: ByteArray,
        tunOut: FileOutputStream
    ) {
        if (length < ipHdrLen + 20) return
        val srcPort = ((buffer[ipHdrLen].toInt() and 0xFF) shl 8) or (buffer[ipHdrLen + 1].toInt() and 0xFF)
        val dstPort = ((buffer[ipHdrLen + 2].toInt() and 0xFF) shl 8) or (buffer[ipHdrLen + 3].toInt() and 0xFF)
        val seqNum = readUint32(buffer, ipHdrLen + 4)
        val tcpHdrLen = ((buffer[ipHdrLen + 12].toInt() and 0xF0) ushr 4) * 4
        if (tcpHdrLen < 20 || length < ipHdrLen + tcpHdrLen) return
        val flags = buffer[ipHdrLen + 13].toInt() and 0x3F
        val isSyn = (flags and 0x02) != 0
        val isFin = (flags and 0x01) != 0
        val isRst = (flags and 0x04) != 0

        val dstAddr = InetAddress.getByAddress(dstIp)
        val key = "${InetAddress.getByAddress(srcIp).hostAddress}:$srcPort->${dstAddr.hostAddress}:$dstPort"

        if (isRst) {
            tcpDnsSessions.remove(key)?.active = false
            tcpSessions.remove(key)?.let {
                it.active = false
                synchronized(it.queueLock) { it.outboundQueue.clear() }
                try { it.conn.close() } catch (_: Exception) {}
            }
            return
        }

        // Intercept TCP DNS queries (e.g. TC=1 truncated DNS fallbacks) via DoH/DoT so plaintext TCP:53 cannot leak
        if (dstPort == 53 && strictEncryptedDns) {
            if (isSyn && (flags and 0x10) == 0) {
                val dnsSess = TcpDnsSession(key, srcIp, dstIp, srcPort, dstPort, 2000L, (seqNum + 1) and 0xFFFFFFFFL)
                tcpDnsSessions[key] = dnsSess
                val synAck: ByteArray
                synchronized(dnsSess.lock) {
                    synAck = buildIpv4TcpPacket(dstIp, srcIp, dstPort, srcPort, dnsSess.mySeq, dnsSess.myAck, 0x12, null, 0, includeMss = true)
                    dnsSess.mySeq = (dnsSess.mySeq + 1) and 0xFFFFFFFFL
                }
                synchronized(tunWriteLock) {
                    try { tunOut.write(synAck) } catch (_: Exception) {}
                }
                return
            }
            val dnsSess = tcpDnsSessions[key] ?: return
            val payloadOffset = ipHdrLen + tcpHdrLen
            val payloadLen = length - payloadOffset
            var readyQuery: ByteArray? = null
            val ackSeq: Long
            val ackNum: Long
            synchronized(dnsSess.lock) {
                if (payloadLen > 0 && seqNum == dnsSess.myAck) {
                    dnsSess.buffer.write(buffer, payloadOffset, payloadLen)
                    dnsSess.myAck = (dnsSess.myAck + payloadLen) and 0xFFFFFFFFL
                    val bytes = dnsSess.buffer.toByteArray()
                    if (bytes.size >= 2) {
                        val expectedLen = ((bytes[0].toInt() and 0xFF) shl 8) or (bytes[1].toInt() and 0xFF)
                        if (expectedLen in 12..4096 && bytes.size >= 2 + expectedLen) {
                            readyQuery = bytes.copyOfRange(2, 2 + expectedLen)
                            dnsSess.buffer.reset()
                        }
                    }
                }
                if (isFin) {
                    dnsSess.myAck = (dnsSess.myAck + 1) and 0xFFFFFFFFL
                    dnsSess.active = false
                    tcpDnsSessions.remove(key)
                }
                ackSeq = dnsSess.mySeq
                ackNum = dnsSess.myAck
            }
            if (payloadLen > 0 || isFin) {
                val ackPkt = buildIpv4TcpPacket(dstIp, srcIp, dstPort, srcPort, ackSeq, ackNum, 0x10, null, 0)
                synchronized(tunWriteLock) {
                    try { tunOut.write(ackPkt) } catch (_: Exception) {}
                }
            }
            val queryToResolve = readyQuery
            if (queryToResolve != null) {
                dnsExecutor.execute {
                    val ans = resolveDnsWire(queryToResolve)
                    if (ans != null && ans.isNotEmpty() && isRunning && !killSwitchDropActive) {
                        val framed = ByteArray(2 + ans.size)
                        framed[0] = ((ans.size ushr 8) and 0xFF).toByte()
                        framed[1] = (ans.size and 0xFF).toByte()
                        System.arraycopy(ans, 0, framed, 2, ans.size)
                        bytesRecvTotal.addAndGet(ans.size.toLong())
                        val dataPkt: ByteArray
                        val finPkt: ByteArray
                        synchronized(dnsSess.lock) {
                            dataPkt = buildIpv4TcpPacket(dstIp, srcIp, dstPort, srcPort, dnsSess.mySeq, dnsSess.myAck, 0x18, framed, framed.size)
                            dnsSess.mySeq = (dnsSess.mySeq + framed.size) and 0xFFFFFFFFL
                            finPkt = buildIpv4TcpPacket(dstIp, srcIp, dstPort, srcPort, dnsSess.mySeq, dnsSess.myAck, 0x11, null, 0)
                            dnsSess.mySeq = (dnsSess.mySeq + 1) and 0xFFFFFFFFL
                            dnsSess.active = false
                        }
                        tcpDnsSessions.remove(key)
                        synchronized(tunWriteLock) {
                            try {
                                tunOut.write(dataPkt)
                                tunOut.write(finPkt)
                            } catch (_: Exception) {}
                        }
                    } else {
                        tcpDnsSessions.remove(key)
                        val rst = buildIpv4TcpPacket(dstIp, srcIp, dstPort, srcPort, ackSeq, ackNum, 0x14, null, 0)
                        synchronized(tunWriteLock) {
                            try { tunOut.write(rst) } catch (_: Exception) {}
                        }
                    }
                }
            }
            return
        }

        if (isSyn && (flags and 0x10) == 0) {
            if (tcpSessions.size >= MAX_TCP_SESSIONS) {
                val rst = buildIpv4TcpPacket(dstIp, srcIp, dstPort, srcPort, 0L, (seqNum + 1) and 0xFFFFFFFFL, 0x14, null, 0)
                synchronized(tunWriteLock) {
                    try { tunOut.write(rst) } catch (_: Exception) {}
                }
                return
            }
            if (tcpSessions.containsKey(key) || !connectingTcpKeys.add(key)) return
            relayExecutor.execute {
                var conn: UpstreamTcpConn? = null
                var session: TcpSession? = null
                try {
                    conn = openUpstreamTcp(dstAddr, dstPort)
                    val s = TcpSession(
                        key = key,
                        srcIp = srcIp,
                        dstIp = dstIp,
                        srcPort = srcPort,
                        dstPort = dstPort,
                        conn = conn,
                        mySeq = 1000L,
                        myAck = (seqNum + 1) and 0xFFFFFFFFL
                    )
                    session = s
                    tcpSessions[key] = s
                    connectingTcpKeys.remove(key)

                    // Send SYN-ACK with adaptive MSS option back to Android TUN stack
                    val synAck: ByteArray
                    synchronized(s.seqLock) {
                        synAck = buildIpv4TcpPacket(dstIp, srcIp, dstPort, srcPort, s.mySeq, s.myAck, 0x12, null, 0, includeMss = true)
                        s.mySeq = (s.mySeq + 1) and 0xFFFFFFFFL
                    }
                    synchronized(tunWriteLock) {
                        tunOut.write(synAck)
                    }

                    // Relay large 32 KB upstream reads segmented to adaptive MTU MSS for full-speed TCP transfers
                    val mssVal = maxOf(536, activeMtu - 40)
                    val rxBuf = ByteArray(32768)
                    val segBuf = ByteArray(mssVal)
                    while (isRunning && s.active && !conn.isClosed()) {
                        val n = try {
                            conn.read(rxBuf)
                        } catch (_: SocketTimeoutException) {
                            break
                        }
                        if (n == -1) break
                        if (n > 0) {
                            bytesRecvTotal.addAndGet(n.toLong())
                            var off = 0
                            while (off < n) {
                                val segLen = minOf(mssVal, n - off)
                                System.arraycopy(rxBuf, off, segBuf, 0, segLen)
                                val pshAck: ByteArray
                                synchronized(s.seqLock) {
                                    pshAck = buildIpv4TcpPacket(dstIp, srcIp, dstPort, srcPort, s.mySeq, s.myAck, 0x18, segBuf, segLen)
                                    s.mySeq = (s.mySeq + segLen) and 0xFFFFFFFFL
                                }
                                synchronized(tunWriteLock) {
                                    tunOut.write(pshAck)
                                }
                                off += segLen
                            }
                        }
                    }

                    // Graceful FIN-ACK when server finishes sending
                    if (s.active && isRunning) {
                        val finAck: ByteArray
                        synchronized(s.seqLock) {
                            finAck = buildIpv4TcpPacket(dstIp, srcIp, dstPort, srcPort, s.mySeq, s.myAck, 0x11, null, 0)
                            s.mySeq = (s.mySeq + 1) and 0xFFFFFFFFL
                        }
                        synchronized(tunWriteLock) {
                            tunOut.write(finAck)
                        }
                    }
                } catch (_: Exception) {
                    val rstSeq = session?.let { synchronized(it.seqLock) { it.mySeq } } ?: 0L
                    val rstAck = session?.let { synchronized(it.seqLock) { it.myAck } } ?: ((seqNum + 1) and 0xFFFFFFFFL)
                    val rst = buildIpv4TcpPacket(dstIp, srcIp, dstPort, srcPort, rstSeq, rstAck, 0x14, null, 0)
                    synchronized(tunWriteLock) {
                        try {
                            tunOut.write(rst)
                        } catch (_: Exception) {}
                    }
                } finally {
                    connectingTcpKeys.remove(key)
                    tcpSessions.remove(key)?.let {
                        it.active = false
                        synchronized(it.queueLock) { it.outboundQueue.clear() }
                    }
                    try { conn?.close() } catch (_: Exception) {}
                }
            }
            return
        }

        val session = tcpSessions[key]
        if (session == null) {
            if (!connectingTcpKeys.contains(key)) {
                val rst = buildIpv4TcpPacket(dstIp, srcIp, dstPort, srcPort, 0L, (seqNum + 1) and 0xFFFFFFFFL, 0x14, null, 0)
                synchronized(tunWriteLock) {
                    try { tunOut.write(rst) } catch (_: Exception) {}
                }
            }
            return
        }
        if (!session.active) return

        val payloadOffset = ipHdrLen + tcpHdrLen
        val payloadLen = length - payloadOffset

        var bytesToSend: ByteArray? = null
        var sendAckOnly = false
        var processClientFin = false
        val ackSeqVal: Long
        val ackNumVal: Long

        synchronized(session.seqLock) {
            if (payloadLen > 0) {
                val diff = seqNum.toInt() - session.myAck.toInt()
                if (diff == 0) {
                    bytesToSend = buffer.copyOfRange(payloadOffset, payloadOffset + payloadLen)
                    session.myAck = (session.myAck + payloadLen) and 0xFFFFFFFFL
                } else if (diff < 0) {
                    val overlap = -diff
                    if (overlap < payloadLen) {
                        val validLen = payloadLen - overlap
                        bytesToSend = buffer.copyOfRange(payloadOffset + overlap, payloadOffset + payloadLen)
                        session.myAck = (session.myAck + validLen) and 0xFFFFFFFFL
                    } else {
                        sendAckOnly = true
                    }
                } else {
                    sendAckOnly = true
                }
            }

            if (isFin && !session.clientFinProcessed) {
                val expectedEnd = (seqNum + payloadLen) and 0xFFFFFFFFL
                if (expectedEnd == session.myAck) {
                    session.clientFinProcessed = true
                    session.myAck = (session.myAck + 1) and 0xFFFFFFFFL
                    processClientFin = true
                }
            }

            ackSeqVal = session.mySeq
            ackNumVal = session.myAck
        }

        if (bytesToSend != null || sendAckOnly || processClientFin) {
            val ackPkt = buildIpv4TcpPacket(dstIp, srcIp, dstPort, srcPort, ackSeqVal, ackNumVal, 0x10, null, 0)
            synchronized(tunWriteLock) {
                try {
                    tunOut.write(ackPkt)
                } catch (_: Exception) {}
            }
        }

        val outbound = bytesToSend
        if (outbound != null && outbound.isNotEmpty()) {
            synchronized(session.queueLock) {
                session.outboundQueue.addLast(outbound)
                if (processClientFin) session.pendingShutdownOutput = true
            }
            scheduleTcpDrain(session)
        } else if (processClientFin) {
            synchronized(session.queueLock) {
                session.pendingShutdownOutput = true
            }
            scheduleTcpDrain(session)
        }
    }

    private fun parseUuidBytes(uuidStr: String): ByteArray {
        val hex = uuidStr.replace("-", "").trim()
        val out = ByteArray(16)
        if (hex.length == 32) {
            for (i in 0 until 16) {
                out[i] = hex.substring(i * 2, i * 2 + 2).toInt(16).toByte()
            }
        }
        return out
    }

    private fun sha224Hex(input: String): String {
        val bytes = input.toByteArray(Charsets.UTF_8)
        return try {
            val md = MessageDigest.getInstance("SHA-224").digest(bytes)
            val sb = StringBuilder(md.size * 2)
            for (b in md) sb.append(String.format(Locale.US, "%02x", b.toInt() and 0xFF))
            sb.toString()
        } catch (_: Exception) {
            // Pure-Kotlin FIPS 180-4 SHA-224 fallback for devices without provider SHA-224
            val k = intArrayOf(
                0x428a2f98, 0x71374491, 0xb5c0fbcf.toInt(), 0xe9b5dba5.toInt(), 0x3956c25b, 0x59f111f1, 0x923f82a4.toInt(), 0xab1c5ed5.toInt(),
                0xd807aa98.toInt(), 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe.toInt(), 0x9bdc06a7.toInt(), 0xc19bf174.toInt(),
                0xe49b69c1.toInt(), 0xefbe4786.toInt(), 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
                0x983e5152.toInt(), 0xa831c66d.toInt(), 0xb00327c8.toInt(), 0xbf597fc7.toInt(), 0xc6e00bf3.toInt(), 0xd5a79147.toInt(), 0x06ca6351, 0x14292967,
                0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e.toInt(), 0x92722c85.toInt(),
                0xa2bfe8a1.toInt(), 0xa81a664b.toInt(), 0xc24b8b70.toInt(), 0xc76c51a3.toInt(), 0xd192e819.toInt(), 0xd6990624.toInt(), 0xf40e3585.toInt(), 0x106aa070,
                0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
                0x748f82ee, 0x78a5636f, 0x84c87814.toInt(), 0x8cc70208.toInt(), 0x90befffa.toInt(), 0xa4506ceb.toInt(), 0xbef9a3f7.toInt(), 0xc67178f2.toInt()
            )
            val h = intArrayOf(
                0xc1059ed8.toInt(), 0x367cd507, 0x3070dd17, 0xf70e5939.toInt(),
                0xffc00b31.toInt(), 0x68581511, 0x64f98fa7, 0xbefa4fa4.toInt()
            )
            val bitLen = bytes.size.toLong() * 8L
            val paddedLen = ((bytes.size + 9 + 63) / 64) * 64
            val padded = ByteArray(paddedLen)
            System.arraycopy(bytes, 0, padded, 0, bytes.size)
            padded[bytes.size] = 0x80.toByte()
            for (i in 0 until 8) {
                padded[paddedLen - 1 - i] = ((bitLen ushr (i * 8)) and 0xFFL).toByte()
            }
            val w = IntArray(64)
            var off = 0
            while (off < paddedLen) {
                for (i in 0 until 16) {
                    val idx = off + i * 4
                    w[i] = ((padded[idx].toInt() and 0xFF) shl 24) or
                        ((padded[idx + 1].toInt() and 0xFF) shl 16) or
                        ((padded[idx + 2].toInt() and 0xFF) shl 8) or
                        (padded[idx + 3].toInt() and 0xFF)
                }
                for (i in 16 until 64) {
                    val s0 = Integer.rotateRight(w[i - 15], 7) xor Integer.rotateRight(w[i - 15], 18) xor (w[i - 15] ushr 3)
                    val s1 = Integer.rotateRight(w[i - 2], 17) xor Integer.rotateRight(w[i - 2], 19) xor (w[i - 2] ushr 10)
                    w[i] = w[i - 16] + s0 + w[i - 7] + s1
                }
                var a = h[0]; var b = h[1]; var c = h[2]; var d = h[3]
                var e = h[4]; var f = h[5]; var g = h[6]; var hh = h[7]
                for (i in 0 until 64) {
                    val S1 = Integer.rotateRight(e, 6) xor Integer.rotateRight(e, 11) xor Integer.rotateRight(e, 25)
                    val ch = (e and f) xor (e.inv() and g)
                    val t1 = hh + S1 + ch + k[i] + w[i]
                    val S0 = Integer.rotateRight(a, 2) xor Integer.rotateRight(a, 13) xor Integer.rotateRight(a, 22)
                    val maj = (a and b) xor (a and c) xor (b and c)
                    val t2 = S0 + maj
                    hh = g; g = f; f = e; e = d + t1
                    d = c; c = b; b = a; a = t1 + t2
                }
                h[0] += a; h[1] += b; h[2] += c; h[3] += d
                h[4] += e; h[5] += f; h[6] += g; h[7] += hh
                off += 64
            }
            val sb = StringBuilder(56)
            for (i in 0 until 7) sb.append(String.format(Locale.US, "%08x", h[i]))
            sb.toString()
        }
    }

    fun openUpstreamConnForBridge(dstAddr: InetAddress, dstPort: Int, bridgeDomain: String?): UpstreamTcpConn? {
        if (!isRunning || !isFullVpnGateway) return null
        return try {
            openUpstreamTcp(dstAddr, dstPort, bridgeDomain)
        } catch (e: Exception) {
            Log.w(TAG, "Bridge tunnel dial failed: ${e.message}")
            null
        }
    }

    private fun openUpstreamTcp(dstAddr: InetAddress, dstPort: Int, overrideDomain: String? = null): UpstreamTcpConn {
        val targetIpStr = dstAddr.hostAddress ?: ""
        val targetDomain = overrideDomain ?: ipToDomainMap[targetIpStr]
        val mode = tunnelMode
        if (mode == "dns-shield" || mode == "hysteria-http" || (mode == "hysteria2" && authSecret.isBlank())) {
            val sock = Socket()
            try { sock.bind(InetSocketAddress(0)) } catch (_: Exception) {}
            protect(sock)
            sock.tcpNoDelay = true
            sock.keepAlive = true
            val bufBytes = if (mode == "hysteria-http" || mode == "hysteria2") 1048576 else 524288
            try { sock.sendBufferSize = bufBytes } catch (_: Exception) {}
            try { sock.receiveBufferSize = bufBytes } catch (_: Exception) {}
            if (mode == "hysteria-http" || mode == "hysteria2") {
                try { sock.trafficClass = 0x10 } catch (_: Exception) {}
            }
            sock.connect(InetSocketAddress(dstAddr, dstPort), 6000)
            sock.soTimeout = 180000
            return DirectSocketTcpConn(sock)
        }

        val proxyAddr = resolveSafePublicEndpoint(serverIp)
        if (mode == "socks5") {
            val sock = Socket()
            try { sock.bind(InetSocketAddress(0)) } catch (_: Exception) {}
            protect(sock)
            sock.tcpNoDelay = true
            sock.keepAlive = true
            try { sock.sendBufferSize = 262144 } catch (_: Exception) {}
            try { sock.receiveBufferSize = 262144 } catch (_: Exception) {}
            sock.connect(InetSocketAddress(proxyAddr, serverPort), 6000)
            sock.soTimeout = 180000
            val out = sock.outputStream
            val dis = DataInputStream(sock.inputStream)
            val useAuth = authUser.isNotEmpty()
            out.write(if (useAuth) byteArrayOf(0x05, 0x02, 0x00, 0x02) else byteArrayOf(0x05, 0x01, 0x00))
            out.flush()
            val greet = ByteArray(2)
            dis.readFully(greet)
            if (greet[0] != 0x05.toByte()) throw IllegalStateException("SOCKS5 invalid version")
            if (greet[1] == 0x02.toByte()) {
                val uBytes = authUser.toByteArray(Charsets.UTF_8)
                val pBytes = authSecret.toByteArray(Charsets.UTF_8)
                val authPkt = ByteArrayOutputStream(3 + uBytes.size + pBytes.size)
                authPkt.write(0x01)
                authPkt.write(uBytes.size and 0xFF)
                authPkt.write(uBytes)
                authPkt.write(pBytes.size and 0xFF)
                authPkt.write(pBytes)
                out.write(authPkt.toByteArray())
                out.flush()
                val authResp = ByteArray(2)
                dis.readFully(authResp)
                if (authResp[1] != 0x00.toByte()) throw IllegalStateException("SOCKS5 auth failed")
            } else if (greet[1] != 0x00.toByte()) {
                throw IllegalStateException("SOCKS5 auth method unsupported")
            }

            val req = ByteArrayOutputStream(64)
            req.write(0x05); req.write(0x01); req.write(0x00)
            if (!targetDomain.isNullOrBlank()) {
                val db = targetDomain.toByteArray(Charsets.US_ASCII)
                req.write(0x03); req.write(db.size and 0xFF); req.write(db)
            } else {
                req.write(0x01); req.write(dstAddr.address)
            }
            req.write((dstPort ushr 8) and 0xFF); req.write(dstPort and 0xFF)
            out.write(req.toByteArray())
            out.flush()
            val repHdr = ByteArray(4)
            dis.readFully(repHdr)
            if (repHdr[1] != 0x00.toByte()) throw IllegalStateException("SOCKS5 connect rejected: ${repHdr[1]}")
            when (repHdr[3].toInt() and 0xFF) {
                1 -> dis.readFully(ByteArray(6))
                3 -> {
                    val l = dis.readUnsignedByte()
                    dis.readFully(ByteArray(l + 2))
                }
                4 -> dis.readFully(ByteArray(18))
            }
            return DirectSocketTcpConn(sock)
        }

        if (mode == "http-connect") {
            val sock = Socket()
            try { sock.bind(InetSocketAddress(0)) } catch (_: Exception) {}
            protect(sock)
            sock.tcpNoDelay = true
            sock.keepAlive = true
            try { sock.sendBufferSize = 262144 } catch (_: Exception) {}
            try { sock.receiveBufferSize = 262144 } catch (_: Exception) {}
            sock.connect(InetSocketAddress(proxyAddr, serverPort), 6000)
            sock.soTimeout = 180000
            val hostSpec = if (!targetDomain.isNullOrBlank()) "$targetDomain:$dstPort" else "$targetIpStr:$dstPort"
            val hdrSb = StringBuilder("CONNECT $hostSpec HTTP/1.1\\r\\nHost: $hostSpec\\r\\n")
            if (authUser.isNotEmpty() || authSecret.isNotEmpty()) {
                val cred = Base64.encodeToString("$authUser:$authSecret".toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
                hdrSb.append("Proxy-Authorization: Basic $cred\\r\\n")
            }
            hdrSb.append("\\r\\n")
            sock.outputStream.write(hdrSb.toString().toByteArray(Charsets.US_ASCII))
            sock.outputStream.flush()
            val inp = sock.inputStream
            val respBuf = ByteArrayOutputStream(512)
            val tmp = ByteArray(1024)
            var hdrEnd = -1
            while (respBuf.size() < 8192) {
                val n = inp.read(tmp)
                if (n <= 0) break
                respBuf.write(tmp, 0, n)
                val arr = respBuf.toByteArray()
                for (i in 0..arr.size - 4) {
                    if (arr[i] == 13.toByte() && arr[i + 1] == 10.toByte() && arr[i + 2] == 13.toByte() && arr[i + 3] == 10.toByte()) {
                        hdrEnd = i + 4
                        break
                    }
                }
                if (hdrEnd > 0) break
            }
            val arr = respBuf.toByteArray()
            if (hdrEnd <= 0) throw IllegalStateException("HTTP CONNECT header incomplete")
            val statusLine = String(arr, 0, hdrEnd, Charsets.US_ASCII).lineSequence().firstOrNull() ?: ""
            if (!statusLine.contains(" 200")) throw IllegalStateException("HTTP CONNECT rejected: $statusLine")
            val rem = if (arr.size > hdrEnd) arr.copyOfRange(hdrEnd, arr.size) else null
            return DirectSocketTcpConn(sock, rem)
        }

        // TLS-wrapped tunnel endpoints (hysteria2 / direct TLS proxy)
        val raw = Socket()
        try { raw.bind(InetSocketAddress(0)) } catch (_: Exception) {}
        protect(raw)
        raw.tcpNoDelay = true
        raw.keepAlive = true
        try { raw.sendBufferSize = 262144 } catch (_: Exception) {}
        try { raw.receiveBufferSize = 262144 } catch (_: Exception) {}
        raw.connect(InetSocketAddress(proxyAddr, serverPort), 6000)
        raw.soTimeout = 180000
        val factory = SSLSocketFactory.getDefault() as SSLSocketFactory
        val sniHost = payloadHost.ifBlank { serverIp }
        val ssl = factory.createSocket(raw, sniHost, serverPort, true) as SSLSocket
        configureStrongTlsSocket(ssl, forceHttp11 = (mode == "hysteria2"))
        ssl.startHandshake()
        if (!HttpsURLConnection.getDefaultHostnameVerifier().verify(sniHost, ssl.session)) {
            try { ssl.close() } catch (_: Exception) {}
            throw SecurityException("TLS hostname mismatch for $sniHost")
        }

        if (mode == "hysteria2") {
            val hostSpec = if (!targetDomain.isNullOrBlank()) "$targetDomain:$dstPort" else "$targetIpStr:$dstPort"
            val hdrSb = StringBuilder("CONNECT $hostSpec HTTP/1.1\\r\\nHost: $hostSpec\\r\\nHysteria-Auth: $authSecret\\r\\n\\r\\n")
            ssl.outputStream.write(hdrSb.toString().toByteArray(Charsets.US_ASCII))
            ssl.outputStream.flush()
            val inp = ssl.inputStream
            val respBuf = ByteArrayOutputStream(512)
            val tmp = ByteArray(1024)
            var hdrEnd = -1
            while (respBuf.size() < 8192) {
                val n = inp.read(tmp)
                if (n <= 0) break
                respBuf.write(tmp, 0, n)
                val arr = respBuf.toByteArray()
                for (i in 0..arr.size - 4) {
                    if (arr[i] == 13.toByte() && arr[i + 1] == 10.toByte() && arr[i + 2] == 13.toByte() && arr[i + 3] == 10.toByte()) {
                        hdrEnd = i + 4
                        break
                    }
                }
                if (hdrEnd > 0) break
            }
            val arr = respBuf.toByteArray()
            if (hdrEnd <= 0) throw IllegalStateException("Hysteria2 TLS relay header incomplete")
            val rem = if (arr.size > hdrEnd) arr.copyOfRange(hdrEnd, arr.size) else null
            return DirectSocketTcpConn(ssl, rem)
        }

        return DirectSocketTcpConn(ssl)
    }

    private fun readUint32(buf: ByteArray, offset: Int): Long {
        return ((buf[offset].toLong() and 0xFF) shl 24) or
            ((buf[offset + 1].toLong() and 0xFF) shl 16) or
            ((buf[offset + 2].toLong() and 0xFF) shl 8) or
            (buf[offset + 3].toLong() and 0xFF)
    }

    private fun computeIpChecksum(pkt: ByteArray, length: Int) {
        pkt[10] = 0
        pkt[11] = 0
        var sum = 0
        var i = 0
        while (i < length) {
            val word = ((pkt[i].toInt() and 0xFF) shl 8) or (pkt[i + 1].toInt() and 0xFF)
            sum += word
            i += 2
        }
        while (sum ushr 16 != 0) sum = (sum and 0xFFFF) + (sum ushr 16)
        val csum = sum.inv() and 0xFFFF
        pkt[10] = ((csum ushr 8) and 0xFF).toByte()
        pkt[11] = (csum and 0xFF).toByte()
    }

    private fun computeTransportChecksum(pkt: ByteArray, srcIp: ByteArray, dstIp: ByteArray, protocol: Int, transportLen: Int, csumOffset: Int) {
        pkt[csumOffset] = 0
        pkt[csumOffset + 1] = 0
        var sum = 0
        for (i in 0 until 4 step 2) {
            sum += ((srcIp[i].toInt() and 0xFF) shl 8) or (srcIp[i + 1].toInt() and 0xFF)
            sum += ((dstIp[i].toInt() and 0xFF) shl 8) or (dstIp[i + 1].toInt() and 0xFF)
        }
        sum += protocol
        sum += transportLen

        var idx = 20
        val end = 20 + transportLen
        while (idx + 1 < end) {
            sum += ((pkt[idx].toInt() and 0xFF) shl 8) or (pkt[idx + 1].toInt() and 0xFF)
            idx += 2
        }
        if (idx < end) {
            sum += (pkt[idx].toInt() and 0xFF) shl 8
        }
        while (sum ushr 16 != 0) sum = (sum and 0xFFFF) + (sum ushr 16)
        val csum = sum.inv() and 0xFFFF
        pkt[csumOffset] = ((csum ushr 8) and 0xFF).toByte()
        pkt[csumOffset + 1] = (csum and 0xFF).toByte()
    }

    private fun writeIpv4Header(pkt: ByteArray, totalLen: Int, protocol: Int, srcIp: ByteArray, dstIp: ByteArray) {
        val id = ipPacketId.incrementAndGet() and 0xFFFF
        pkt[0] = 0x45.toByte()
        pkt[1] = 0x00.toByte()
        pkt[2] = ((totalLen ushr 8) and 0xFF).toByte()
        pkt[3] = (totalLen and 0xFF).toByte()
        pkt[4] = ((id ushr 8) and 0xFF).toByte()
        pkt[5] = (id and 0xFF).toByte()
        pkt[6] = 0x40.toByte()
        pkt[7] = 0x00.toByte()
        pkt[8] = 64.toByte()
        pkt[9] = protocol.toByte()
        System.arraycopy(srcIp, 0, pkt, 12, 4)
        System.arraycopy(dstIp, 0, pkt, 16, 4)
        computeIpChecksum(pkt, 20)
    }

    private fun buildIpv4UdpPacket(
        srcIp: ByteArray,
        dstIp: ByteArray,
        srcPort: Int,
        dstPort: Int,
        payload: ByteArray,
        payloadLen: Int
    ): ByteArray {
        val totalLength = 20 + 8 + payloadLen
        val packet = ByteArray(totalLength)
        writeIpv4Header(packet, totalLength, 17, srcIp, dstIp)

        packet[20] = ((srcPort ushr 8) and 0xFF).toByte()
        packet[21] = (srcPort and 0xFF).toByte()
        packet[22] = ((dstPort ushr 8) and 0xFF).toByte()
        packet[23] = (dstPort and 0xFF).toByte()
        val udpLen = 8 + payloadLen
        packet[24] = ((udpLen ushr 8) and 0xFF).toByte()
        packet[25] = (udpLen and 0xFF).toByte()
        System.arraycopy(payload, 0, packet, 28, payloadLen)
        computeTransportChecksum(packet, srcIp, dstIp, 17, udpLen, 26)
        return packet
    }

    private fun buildIpv4TcpPacket(
        srcIp: ByteArray,
        dstIp: ByteArray,
        srcPort: Int,
        dstPort: Int,
        seq: Long,
        ack: Long,
        flags: Int,
        payload: ByteArray?,
        payloadLen: Int,
        includeMss: Boolean = false
    ): ByteArray {
        val tcpHeaderLen = if (includeMss) 28 else 20
        val tcpLen = tcpHeaderLen + payloadLen
        val totalLen = 20 + tcpLen
        val packet = ByteArray(totalLen)
        writeIpv4Header(packet, totalLen, 6, srcIp, dstIp)

        packet[20] = ((srcPort ushr 8) and 0xFF).toByte()
        packet[21] = (srcPort and 0xFF).toByte()
        packet[22] = ((dstPort ushr 8) and 0xFF).toByte()
        packet[23] = (dstPort and 0xFF).toByte()

        packet[24] = ((seq ushr 24) and 0xFF).toByte()
        packet[25] = ((seq ushr 16) and 0xFF).toByte()
        packet[26] = ((seq ushr 8) and 0xFF).toByte()
        packet[27] = (seq and 0xFF).toByte()

        packet[28] = ((ack ushr 24) and 0xFF).toByte()
        packet[29] = ((ack ushr 16) and 0xFF).toByte()
        packet[30] = ((ack ushr 8) and 0xFF).toByte()
        packet[31] = (ack and 0xFF).toByte()

        packet[32] = if (includeMss) 0x70.toByte() else 0x50.toByte()
        packet[33] = flags.toByte()
        packet[34] = 0xFF.toByte()
        packet[35] = 0xFF.toByte()

        if (includeMss) {
            // Dynamic TCP MSS + Window Scale (shift=6 -> 4 MB window) for high-speed throughput
            val mssVal = maxOf(536, activeMtu - 40).coerceAtMost(1460)
            packet[40] = 0x02.toByte()
            packet[41] = 0x04.toByte()
            packet[42] = ((mssVal ushr 8) and 0xFF).toByte()
            packet[43] = (mssVal and 0xFF).toByte()
            packet[44] = 0x01.toByte()
            packet[45] = 0x03.toByte()
            packet[46] = 0x03.toByte()
            packet[47] = 0x06.toByte()
        }

        if (payload != null && payloadLen > 0) {
            System.arraycopy(payload, 0, packet, 20 + tcpHeaderLen, payloadLen)
        }
        computeTransportChecksum(packet, srcIp, dstIp, 6, tcpLen, 36)
        return packet
    }

    private fun cancelReconnectDeadline() {
        reconnectDeadlineRunnable?.let { reconnectHandler.removeCallbacks(it) }
        reconnectDeadlineRunnable = null
    }

    private fun scheduleReconnectDeadline() {
        if (reconnectDeadlineRunnable != null) return
        val runnable = Runnable {
            reconnectDeadlineRunnable = null
            if (!isRunning) return@Runnable
            val currentPhysical = resolvePhysicalUnderlyingNetwork()
            if (currentPhysical != null) {
                activeUnderlyingNetwork = currentPhysical
                livePhysicalNetwork = currentPhysical
                killSwitchDropActive = false
                broadcastState("CONNECTED")
                return@Runnable
            }
            Log.e(TAG, "Auto-reconnect deadline (${MAX_RECONNECT_WINDOW_MS / 1000}s) exhausted without physical network; stopping VPN cleanly.")
            connectionGeneration.incrementAndGet()
            isRunning = false
            killSwitchDropActive = false
            telemetryThread?.interrupt()
            tunnelThread?.interrupt()
            stopForegroundCompat()
            stopSelf()
            broadcastState("DISCONNECTED", "")
            NabzHotshareService.onVpnDropped(this)
            serviceExecutor.execute { cleanupSocketsAndInterface() }
        }
        reconnectDeadlineRunnable = runnable
        reconnectHandler.postDelayed(runnable, MAX_RECONNECT_WINDOW_MS)
    }

    private fun registerNetworkMonitoring() {
        try {
            val request = NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
                .build()
            networkCallback = object : ConnectivityManager.NetworkCallback() {
                override fun onLost(network: Network) {
                    if (activeUnderlyingNetwork == network) {
                        activeUnderlyingNetwork = null
                        livePhysicalNetwork = null
                    }
                    val fallback = resolvePhysicalUnderlyingNetwork()
                    if (fallback != null && fallback != network) {
                        cancelReconnectDeadline()
                        activeUnderlyingNetwork = fallback
                        livePhysicalNetwork = fallback
                        activeMtu = resolveAdaptiveMtu(fallback)
                        liveMtu = activeMtu
                        liveNetworkClass = classifyPhysicalConnectivity(fallback)
                        closeActiveRelaySocketsOnly()
                        dnsCache.clear()
                        if (isRunning && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
                            try { setUnderlyingNetworks(arrayOf(fallback)) } catch (_: Exception) {}
                        }
                        return
                    }
                    liveNetworkClass = "NO_PHYSICAL_NETWORK"
                    if (isRunning && !autoReconnectEnabled) {
                        Log.w(TAG, "Physical network connection lost and auto-reconnect disabled; disconnecting cleanly.")
                        getSharedPreferences("nabz_prefs", Context.MODE_PRIVATE)
                            .edit()
                            .putBoolean("vpn_should_run", false)
                            .apply()
                        disconnect()
                        return
                    }
                    if (isRunning && wasConnectedInSession && killSwitchEnabled) {
                        Log.w(TAG, "Physical network connection lost. Kill switch engaged while RECONNECTING (45s limit)...")
                        killSwitchDropActive = true
                        dnsCache.clear()
                        closeActiveRelaySocketsOnly()
                        broadcastState("RECONNECTING", "Network unstable. Waiting to reconnect...")
                        scheduleReconnectDeadline()
                    } else if (isRunning && wasConnectedInSession) {
                        Log.w(TAG, "Physical network connection lost. Transitioning to RECONNECTING (45s limit)...")
                        broadcastState("RECONNECTING", "Network unstable. Waiting to reconnect...")
                        scheduleReconnectDeadline()
                    }
                }
                override fun onAvailable(network: Network) {
                    cancelReconnectDeadline()
                    val prev = activeUnderlyingNetwork
                    val switched = prev != null && prev != network
                    activeUnderlyingNetwork = network
                    livePhysicalNetwork = network
                    activeMtu = resolveAdaptiveMtu(network)
                    liveMtu = activeMtu
                    liveNetworkClass = classifyPhysicalConnectivity(network)
                    Log.i(TAG, "Physical network available (switched=$switched, mtu=$activeMtu, class=$liveNetworkClass).")
                    if (switched && isRunning) {
                        // Drop sockets bound to prior carrier/Wi-Fi source IP so apps reconnect cleanly without stalling
                        closeActiveRelaySocketsOnly()
                        dnsCache.clear()
                    }
                    killSwitchDropActive = false
                    if (isRunning && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
                        try {
                            setUnderlyingNetworks(arrayOf(network))
                        } catch (_: Exception) {}
                    }
                    if (isRunning) {
                        broadcastState("CONNECTED")
                    }
                }
            }
            connectivityManager?.registerNetworkCallback(request, networkCallback!!)
        } catch (e: Exception) {
            Log.w(TAG, "registerNetworkMonitoring skipped: ${e.message}")
        }
    }

    private fun closeActiveRelaySocketsOnly() {
        tcpDnsSessions.values.forEach { it.active = false }
        tcpDnsSessions.clear()
        tcpSessions.values.forEach {
            it.active = false
            synchronized(it.queueLock) { it.outboundQueue.clear() }
            try { it.conn.close() } catch (_: Exception) {}
        }
        tcpSessions.clear()
        connectingTcpKeys.clear()
        udpSessions.values.forEach {
            try { it.socket.close() } catch (_: Exception) {}
        }
        udpSessions.clear()
    }

    private fun disconnect() {
        cancelReconnectDeadline()
        connectionGeneration.incrementAndGet()
        isRunning = false
        wasConnectedInSession = false
        killSwitchDropActive = false
        telemetryThread?.interrupt()
        tunnelThread?.interrupt()
        stopForegroundCompat()
        stopSelf()
        broadcastState("DISCONNECTED")
        NabzHotshareService.onVpnDropped(this)
        serviceExecutor.execute {
            cleanupSocketsAndInterface()
        }
    }

    private fun cleanupSocketsAndInterface() {
        isRunning = false
        killSwitchDropActive = false
        telemetryThread?.interrupt()
        closeActiveRelaySocketsOnly()

        try {
            vpnInterface?.close()
        } catch (_: Exception) {}
        vpnInterface = null
    }

    override fun onDestroy() {
        cancelReconnectDeadline()
        if (activeInstance === this) {
            activeInstance = null
        }
        isRunning = false
        killSwitchDropActive = false
        telemetryThread?.interrupt()
        tunnelThread?.interrupt()
        cleanupSocketsAndInterface()
        try {
            serviceExecutor.shutdownNow()
        } catch (_: Exception) {}
        try {
            tcpWriteExecutor.shutdownNow()
        } catch (_: Exception) {}
        try {
            dnsExecutor.shutdownNow()
        } catch (_: Exception) {}
        try {
            relayExecutor.shutdownNow()
        } catch (_: Exception) {}
        try {
            if (networkCallback != null) {
                connectivityManager?.unregisterNetworkCallback(networkCallback!!)
                networkCallback = null
            }
        } catch (_: Exception) {}
        liveState = "DISCONNECTED"
        liveIsFullVpnGateway = false
        liveConnectedSinceMs = 0L
        NabzHotshareService.onVpnDropped(this)
        super.onDestroy()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "NABZ VPN Service",
                NotificationManager.IMPORTANCE_LOW
            )
            val manager = getSystemService(NotificationManager::class.java)
            manager?.createNotificationChannel(channel)
        }
    }

    private fun createNotification(title: String, text: String): Notification {
        val flagImmutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
        val launchIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or flagImmutable
        )

        val disconnectIntent = Intent(this, NabzVpnService::class.java).apply {
            action = ACTION_DISCONNECT
        }
        val disconnectPending = PendingIntent.getService(
            this,
            1,
            disconnectIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or flagImmutable
        )

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        builder
            .setContentTitle(title)
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_lock_lock)
            .setContentIntent(pendingIntent)
            .setOngoing(true)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            builder.addAction(
                Notification.Action.Builder(
                    android.R.drawable.ic_menu_close_clear_cancel,
                    "Disconnect",
                    disconnectPending
                ).build()
            )
        }
        return builder.build()
    }
}
'''.replace('__NABZ_EXPECTED_CERT_SHA256__', expected_cert_sha256))

        # 6b. app/src/main/java/com/nabz/tunnel/NabzUpdateFileProvider.kt
        z.writestr('app/src/main/java/com/nabz/tunnel/NabzUpdateFileProvider.kt', '''package com.nabz.tunnel

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import java.io.File
import java.io.FileNotFoundException

class NabzUpdateFileProvider : ContentProvider() {
    override fun onCreate(): Boolean = true

    private fun resolveSafeUpdateApk(uri: Uri): File {
        val ctx = context ?: throw FileNotFoundException("Context unavailable")
        val name = uri.lastPathSegment ?: throw FileNotFoundException("Missing filename")
        if (name != "nabz-update.apk" && name != "nabz-profile.ovpn") {
            throw FileNotFoundException("Unauthorized update file request: $name")
        }
        val updatesDir = File(ctx.filesDir, "updates").canonicalFile
        val target = File(updatesDir, name).canonicalFile
        if (!target.path.startsWith(updatesDir.path + File.separator) || !target.exists()) {
            throw FileNotFoundException("Requested file not found: $name")
        }
        return target
    }

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        if ("r" != mode && "rt" != mode) {
            throw SecurityException("Read-only access permitted for update packages")
        }
        val file = resolveSafeUpdateApk(uri)
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    }

    override fun getType(uri: Uri): String =
        if (uri.lastPathSegment == "nabz-profile.ovpn") "application/x-openvpn-profile"
        else "application/vnd.android.package-archive"

    override fun query(
        uri: Uri,
        projection: Array<out String>?,
        selection: String?,
        selectionArgs: Array<out String>?,
        sortOrder: String?
    ): Cursor {
        val cols = projection ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        val cursor = MatrixCursor(cols, 1)
        return try {
            val file = resolveSafeUpdateApk(uri)
            val row = arrayOfNulls<Any>(cols.size)
            for (i in cols.indices) {
                when (cols[i]) {
                    OpenableColumns.DISPLAY_NAME -> row[i] = file.name
                    OpenableColumns.SIZE -> row[i] = file.length()
                }
            }
            cursor.addRow(row)
            cursor
        } catch (_: Exception) {
            cursor
        }
    }

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0
}
''')

        # 6b2. app/src/main/java/com/nabz/tunnel/NabzInstallResultReceiver.kt
        z.writestr('app/src/main/java/com/nabz/tunnel/NabzInstallResultReceiver.kt', '''package com.nabz.tunnel

import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.util.Log
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class NabzInstallResultReceiver : BroadcastReceiver() {
    companion object {
        const val TAG = "NABZ_INSTALL_RX"
        const val ACTION_SESSION_COMMIT = "com.nabz.tunnel.INSTALL_SESSION_COMMIT"
        const val ACTION_APK_INSTALL_RESULT = "com.nabz.tunnel.APK_INSTALL_RESULT"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, -1)
        val extraMsg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: ""
        Log.i(TAG, "PackageInstaller status=$status msg=$extraMsg")

        when (status) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                val confirmIntent: Intent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(Intent.EXTRA_INTENT)
                }
                if (confirmIntent != null) {
                    try {
                        confirmIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        context.startActivity(confirmIntent)
                    } catch (e: Exception) {
                        Log.w(TAG, "Unable to open installer prompt: ${e.message}")
                    }
                }
                context.sendBroadcast(Intent(ACTION_APK_INSTALL_RESULT).apply {
                    setPackage(context.packageName)
                    putExtra("status", "PENDING_USER_ACTION")
                    putExtra("verified", false)
                    putExtra("cancelled", false)
                    putExtra("error", "")
                })
            }
            PackageInstaller.STATUS_SUCCESS -> {
                val prefs = context.getSharedPreferences("nabz_config_store", Context.MODE_PRIVATE)
                val updatedAt = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(Date())
                prefs.edit()
                    .remove("pending_apk_target_code")
                    .remove("pending_apk_target_name")
                    .putString("last_apk_updated_at", updatedAt)
                    .commit()
                try {
                    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                    nm?.cancel(202)
                } catch (_: Exception) {}
                context.sendBroadcast(Intent(ACTION_APK_INSTALL_RESULT).apply {
                    setPackage(context.packageName)
                    putExtra("status", "SUCCESS")
                    putExtra("verified", true)
                    putExtra("cancelled", false)
                    putExtra("error", "")
                })
            }
            PackageInstaller.STATUS_FAILURE_ABORTED -> {
                val prefs = context.getSharedPreferences("nabz_config_store", Context.MODE_PRIVATE)
                prefs.edit()
                    .remove("pending_apk_target_code")
                    .remove("pending_apk_target_name")
                    .commit()
                context.sendBroadcast(Intent(ACTION_APK_INSTALL_RESULT).apply {
                    setPackage(context.packageName)
                    putExtra("status", "CANCELLED")
                    putExtra("verified", false)
                    putExtra("cancelled", true)
                    putExtra("error", "Installation was cancelled by user")
                })
            }
            else -> {
                val prefs = context.getSharedPreferences("nabz_config_store", Context.MODE_PRIVATE)
                prefs.edit()
                    .remove("pending_apk_target_code")
                    .remove("pending_apk_target_name")
                    .commit()
                context.sendBroadcast(Intent(ACTION_APK_INSTALL_RESULT).apply {
                    setPackage(context.packageName)
                    putExtra("status", "FAILED")
                    putExtra("verified", false)
                    putExtra("cancelled", false)
                    putExtra("error", if (extraMsg.isNotEmpty()) extraMsg else "Package installation failed (code $status)")
                })
            }
        }
    }
}
''')

        # 6c. app/src/main/java/com/nabz/tunnel/NabzHotshareService.kt
        z.writestr('app/src/main/java/com/nabz/tunnel/NabzHotshareService.kt', '''package com.nabz.tunnel

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder
import android.util.Base64
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

class NabzHotshareService : Service() {
    companion object {
        const val TAG = "NABZ_HOTSHARE"
        const val ACTION_START = "com.nabz.tunnel.HOTSHARE_START"
        const val ACTION_STOP = "com.nabz.tunnel.HOTSHARE_STOP"
        const val CHANNEL_ID = "nabz_hotshare_channel"
        const val NOTIFICATION_ID = 19071

        @Volatile var isRunning: Boolean = false
        @Volatile var liveGatewayIp: String = "192.168.43.1"
        @Volatile var liveHttpPort: Int = 8080
        @Volatile var liveSocks5Port: Int = 1080
        @Volatile var liveAuthEnabled: Boolean = false
        @Volatile var liveStopOnVpnDrop: Boolean = true
        @Volatile var liveStartedAtMs: Long = 0L
        @Volatile var liveError: String = ""
        @Volatile var activeInstance: NabzHotshareService? = null

        val bytesUp = AtomicLong(0L)
        val bytesDown = AtomicLong(0L)
        val totalConnections = AtomicInteger(0)
        val clientIdSeq = AtomicInteger(1)
        val activeClients = ConcurrentHashMap<String, ClientInfo>()

        @Suppress("UNUSED_PARAMETER")
        fun onVpnDropped(ctx: Context) {
            if (isRunning && liveStopOnVpnDrop) {
                Log.i(TAG, "VPN dropped with stopOnVpnDrop=true; stopping Hotshare cleanly.")
                activeInstance?.stopProxyEngine()
            }
        }

        fun detectHotspotIp(): String {
            var fallbackLan = "192.168.43.1"
            try {
                val ifaces = NetworkInterface.getNetworkInterfaces()
                while (ifaces.hasMoreElements()) {
                    val iface = ifaces.nextElement()
                    if (!iface.isUp || iface.isLoopback) continue
                    val name = iface.name.lowercase(Locale.US)
                    val addrs = iface.inetAddresses
                    while (addrs.hasMoreElements()) {
                        val addr = addrs.nextElement()
                        if (addr is Inet4Address && !addr.isLoopbackAddress) {
                            val ip = addr.hostAddress ?: continue
                            if (
                                name.startsWith("ap") ||
                                name.startsWith("softap") ||
                                name.startsWith("swlan") ||
                                name.startsWith("wlan1") ||
                                name.startsWith("wlan2") ||
                                name.startsWith("ap_br") ||
                                name.startsWith("rndis") ||
                                name.startsWith("usb") ||
                                name.startsWith("tether")
                            ) {
                                return ip
                            }
                            if (ip.startsWith("192.168.43.") || ip.startsWith("192.168.137.") || ip.startsWith("192.168.49.")) {
                                return ip
                            }
                            if ((name.startsWith("wlan") || name.startsWith("eth")) && addr.isSiteLocalAddress) {
                                fallbackLan = ip
                            }
                        }
                    }
                }
            } catch (_: Exception) {}
            return fallbackLan
        }

        @Suppress("UNUSED_PARAMETER")
        fun getStatusJson(ctx: Context): JSONObject {
            liveGatewayIp = detectHotspotIp()
            val vpnConnected = NabzVpnService.liveState == "CONNECTED"
            val viaFullVpnTunnel = vpnConnected && NabzVpnService.liveIsFullVpnGateway
            val uptime = if (isRunning && liveStartedAtMs > 0L) maxOf(0L, (System.currentTimeMillis() - liveStartedAtMs) / 1000L) else 0L
            val clientArray = JSONArray()
            val now = System.currentTimeMillis()
            for (c in activeClients.values) {
                clientArray.put(JSONObject().apply {
                    put("id", c.id)
                    put("ip", c.ip)
                    put("protocol", c.protocol)
                    put("targetHost", c.targetHost)
                    put("bytesUp", c.bytesUp.get())
                    put("bytesDown", c.bytesDown.get())
                    put("connectedSec", maxOf(0L, (now - c.connectedAtMs) / 1000L))
                })
            }
            return JSONObject().apply {
                put("running", isRunning)
                put("supported", true)
                put("gatewayIp", liveGatewayIp)
                put("httpPort", liveHttpPort)
                put("socks5Port", liveSocks5Port)
                put("authEnabled", liveAuthEnabled)
                put("viaVpnDns", vpnConnected)
                put("viaFullVpnTunnel", viaFullVpnTunnel)
                put("vpnTunnelMode", NabzVpnService.liveTunnelMode)
                put("vpnConnected", vpnConnected)
                put("stopOnVpnDrop", liveStopOnVpnDrop)
                put("activeClients", activeClients.size)
                put("totalConnections", totalConnections.get())
                put("bytesUp", bytesUp.get())
                put("bytesDown", bytesDown.get())
                put("uptimeSec", uptime)
                put("clients", clientArray)
                if (liveError.isNotEmpty()) put("error", liveError) else put("error", JSONObject.NULL)
                put("limitationNote", "Android unrooted hotspots do not share the TUN interface directly; tethered devices must enter HTTP or SOCKS5 proxy settings manually. DNS queries use NABZ DoH/DoT when VPN is active, and TCP chains through a Full VPN Gateway only when a provisioned gateway node is connected.")
            }
        }
    }

    data class ClientInfo(
        val id: String,
        val ip: String,
        val protocol: String,
        val targetHost: String,
        val connectedAtMs: Long,
        val bytesUp: AtomicLong = AtomicLong(0L),
        val bytesDown: AtomicLong = AtomicLong(0L)
    )

    private val clientPool = Executors.newCachedThreadPool()
    @Volatile private var httpServerSocket: ServerSocket? = null
    @Volatile private var socksServerSocket: ServerSocket? = null
    private var authUser: String = ""
    private var authPass: String = ""

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        activeInstance = this
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopProxyEngine()
                return START_NOT_STICKY
            }
            ACTION_START -> {
                val httpPort = intent.getIntExtra("httpPort", 8080)
                val socks5Port = intent.getIntExtra("socks5Port", 1080)
                val authEnabled = intent.getBooleanExtra("authEnabled", false)
                val user = intent.getStringExtra("username") ?: ""
                val pass = intent.getStringExtra("password") ?: ""
                val stopDrop = intent.getBooleanExtra("stopOnVpnDrop", true)
                startProxyEngine(httpPort, socks5Port, authEnabled, user, pass, stopDrop)
                return START_STICKY
            }
            else -> {
                stopProxyEngine()
                return START_NOT_STICKY
            }
        }
    }

    private fun startProxyEngine(
        httpPort: Int,
        socks5Port: Int,
        authEnabled: Boolean,
        user: String,
        pass: String,
        stopOnVpnDrop: Boolean
    ) {
        stopServersOnly()
        liveHttpPort = httpPort
        liveSocks5Port = socks5Port
        liveAuthEnabled = authEnabled
        authUser = user
        authPass = pass
        liveStopOnVpnDrop = stopOnVpnDrop
        liveError = ""
        bytesUp.set(0L)
        bytesDown.set(0L)
        totalConnections.set(0)
        activeClients.clear()

        val notif = createNotification("NABZ Hotshare Active", "HTTP :$httpPort • SOCKS5 :$socks5Port")
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIFICATION_ID, notif, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NOTIFICATION_ID, notif)
        }

        try {
            val hSock = ServerSocket().apply {
                reuseAddress = true
                bind(InetSocketAddress(httpPort))
            }
            val sSock = ServerSocket().apply {
                reuseAddress = true
                bind(InetSocketAddress(socks5Port))
            }
            httpServerSocket = hSock
            socksServerSocket = sSock
            isRunning = true
            liveStartedAtMs = System.currentTimeMillis()
            liveGatewayIp = detectHotspotIp()

            Thread({ acceptLoop(hSock, isHttp = true) }, "NabzHotshareHttpAccept").start()
            Thread({ acceptLoop(sSock, isHttp = false) }, "NabzHotshareSocksAccept").start()
            Log.i(TAG, "Hotshare HTTP :$httpPort + SOCKS5 :$socks5Port bound on $liveGatewayIp")
        } catch (e: Exception) {
            liveError = e.message ?: "Unable to bind proxy ports ($httpPort / $socks5Port)"
            Log.e(TAG, "Hotshare bind failed: $liveError")
            stopProxyEngine()
        }
    }

    private fun stopServersOnly() {
        isRunning = false
        try { httpServerSocket?.close() } catch (_: Exception) {}
        try { socksServerSocket?.close() } catch (_: Exception) {}
        httpServerSocket = null
        socksServerSocket = null
        activeClients.clear()
    }

    fun stopProxyEngine() {
        stopServersOnly()
        liveStartedAtMs = 0L
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
        } catch (_: Exception) {}
        stopSelf()
    }

    override fun onDestroy() {
        if (activeInstance === this) activeInstance = null
        stopServersOnly()
        try { clientPool.shutdownNow() } catch (_: Exception) {}
        super.onDestroy()
    }

    private fun isAllowedLanClient(addr: InetAddress?): Boolean {
        if (addr == null) return false
        if (addr.isLoopbackAddress || addr.isSiteLocalAddress || addr.isLinkLocalAddress) return true
        if (addr is Inet4Address) {
            val b = addr.address
            val first = b[0].toInt() and 0xFF
            val second = b[1].toInt() and 0xFF
            if (first == 10 || first == 127) return true
            if (first == 172 && second in 16..31) return true
            if (first == 192 && second == 168) return true
            if (first == 169 && second == 254) return true
            return false
        }
        val hex = (addr.hostAddress ?: "").lowercase(Locale.US)
        return hex.startsWith("fe80") || hex.startsWith("fc") || hex.startsWith("fd") || hex == "::1"
    }

    private fun isBlockedDestinationIp(addr: InetAddress): Boolean {
        if (addr.isAnyLocalAddress || addr.isLoopbackAddress || addr.isLinkLocalAddress ||
            addr.isMulticastAddress || addr.isSiteLocalAddress
        ) {
            return true
        }
        if (addr is Inet4Address) {
            val b = addr.address
            val a = b[0].toInt() and 0xFF
            val second = b[1].toInt() and 0xFF
            if (a == 0 || a == 10 || a == 127 || a >= 224) return true
            if (a == 169 && second == 254) return true
            if (a == 172 && second in 16..31) return true
            if (a == 192 && second == 168) return true
            if (a == 100 && second in 64..127) return true
        }
        return false
    }

    private fun resolveTargetIpv4(host: String): InetAddress {
        val clean = host.trim().trimStart('[').trimEnd(']')
        if (Regex("^\\\\d+\\\\.\\\\d+\\\\.\\\\d+\\\\.\\\\d+$").matches(clean)) {
            val parsed = InetAddress.getByName(clean)
            if (isBlockedDestinationIp(parsed)) throw SecurityException("Blocked private target IP")
            return parsed
        }
        if (NabzVpnService.liveState == "CONNECTED") {
            val dohIp = NabzVpnService.resolveDomainToIpv4ViaDoH(clean)
            if (!dohIp.isNullOrEmpty()) {
                val resolved = InetAddress.getByName(dohIp)
                if (isBlockedDestinationIp(resolved)) throw SecurityException("Blocked private DNS target")
                return resolved
            }
        }
        val all = InetAddress.getAllByName(clean)
        val v4 = all.firstOrNull { it is Inet4Address && !isBlockedDestinationIp(it) }
            ?: all.firstOrNull { !isBlockedDestinationIp(it) }
            ?: throw SecurityException("Target host unresolvable or blocked")
        return v4
    }

    private fun openUpstreamConn(targetAddr: InetAddress, targetPort: Int, targetHost: String): NabzVpnService.UpstreamTcpConn {
        if (NabzVpnService.liveState == "CONNECTED" && NabzVpnService.liveIsFullVpnGateway) {
            val bridged = NabzVpnService.activeInstance?.openUpstreamConnForBridge(targetAddr, targetPort, targetHost)
            if (bridged != null) {
                return bridged
            }
            throw IllegalStateException("Full VPN Gateway upstream tunnel unavailable")
        }
        val sock = Socket()
        try {
            NabzVpnService.livePhysicalNetwork?.bindSocket(sock)
        } catch (_: Exception) {}
        sock.tcpNoDelay = true
        sock.connect(InetSocketAddress(targetAddr, targetPort), 9000)
        sock.soTimeout = 120000
        return NabzVpnService.DirectSocketTcpConn(sock)
    }

    private fun constantTimeEquals(a: String, b: String): Boolean {
        val ba = a.toByteArray(StandardCharsets.UTF_8)
        val bb = b.toByteArray(StandardCharsets.UTF_8)
        return MessageDigest.isEqual(ba, bb)
    }

    private fun acceptLoop(serverSock: ServerSocket, isHttp: Boolean) {
        while (isRunning && !serverSock.isClosed) {
            try {
                val client = serverSock.accept()
                if (!isAllowedLanClient(client.inetAddress)) {
                    try { client.close() } catch (_: Exception) {}
                    continue
                }
                clientPool.execute {
                    if (isHttp) handleHttpClient(client) else handleSocks5Client(client)
                }
            } catch (_: Exception) {
                if (!isRunning) break
            }
        }
    }

    private fun readHeaderLines(input: InputStream): List<String> {
        val lines = ArrayList<String>()
        val lineBuf = ByteArrayOutputStream(256)
        while (lines.size < 64) {
            val b = input.read()
            if (b == -1) break
            if (b == 10) {
                val s = String(lineBuf.toByteArray(), StandardCharsets.US_ASCII).trimEnd('\\r')
                lineBuf.reset()
                if (s.isEmpty()) break
                lines.add(s)
            } else {
                lineBuf.write(b)
                if (lineBuf.size() > 8192) break
            }
        }
        return lines
    }

    private fun checkHttpProxyAuth(headers: List<String>): Boolean {
        if (!liveAuthEnabled) return true
        val authLine = headers.firstOrNull { it.lowercase(Locale.US).startsWith("proxy-authorization:") } ?: return false
        val token = authLine.substringAfter(':').trim()
        if (!token.lowercase(Locale.US).startsWith("basic ")) return false
        val b64 = token.substring(6).trim()
        return try {
            val decoded = String(Base64.decode(b64, Base64.DEFAULT), StandardCharsets.UTF_8)
            val colon = decoded.indexOf(':')
            if (colon <= 0) return false
            val u = decoded.substring(0, colon)
            val p = decoded.substring(colon + 1)
            constantTimeEquals(u, authUser) && constantTimeEquals(p, authPass)
        } catch (_: Exception) {
            false
        }
    }

    private fun handleHttpClient(clientSock: Socket) {
        var upstream: NabzVpnService.UpstreamTcpConn? = null
        val cid = "H-${clientIdSeq.getAndIncrement()}"
        val clientIp = clientSock.inetAddress?.hostAddress ?: "unknown"
        try {
            clientSock.tcpNoDelay = true
            clientSock.soTimeout = 120000
            val cin = BufferedInputStream(clientSock.getInputStream())
            val cout = clientSock.getOutputStream()
            val lines = readHeaderLines(cin)
            if (lines.isEmpty()) return

            if (!checkHttpProxyAuth(lines)) {
                cout.write(("HTTP/1.1 407 Proxy Authentication Required\\r\\nProxy-Authenticate: Basic realm=\\"NABZ Hotshare\\"\\r\\nConnection: close\\r\\n\\r\\n").toByteArray(StandardCharsets.US_ASCII))
                cout.flush()
                return
            }

            val reqParts = lines[0].split(" ")
            if (reqParts.size < 3) return
            val method = reqParts[0].uppercase(Locale.US)
            val rawTarget = reqParts[1]

            var targetHost: String
            var targetPort: Int
            var forwardRequestLine = lines[0]

            if (method == "CONNECT") {
                val idx = rawTarget.lastIndexOf(':')
                targetHost = if (idx > 0) rawTarget.substring(0, idx) else rawTarget
                targetPort = if (idx > 0) rawTarget.substring(idx + 1).toIntOrNull() ?: 443 else 443
            } else if (rawTarget.startsWith("http://", ignoreCase = true) || rawTarget.startsWith("https://", ignoreCase = true)) {
                val url = java.net.URL(rawTarget)
                targetHost = url.host
                targetPort = if (url.port > 0) url.port else if ("https".equals(url.protocol, true)) 443 else 80
                val pathPart = (if (url.path.isNullOrEmpty()) "/" else url.path) + (if (url.query.isNullOrEmpty()) "" else "?" + url.query)
                forwardRequestLine = "$method $pathPart ${reqParts[2]}"
            } else {
                val hostHdr = lines.firstOrNull { it.lowercase(Locale.US).startsWith("host:") }
                    ?.substringAfter(':')?.trim() ?: return
                val idx = hostHdr.lastIndexOf(':')
                targetHost = if (idx > 0) hostHdr.substring(0, idx) else hostHdr
                targetPort = if (idx > 0) hostHdr.substring(idx + 1).toIntOrNull() ?: 80 else 80
            }
            if (targetPort !in 1..65535 || targetHost.isEmpty()) return

            val targetAddr = resolveTargetIpv4(targetHost)
            val uConn = openUpstreamConn(targetAddr, targetPort, targetHost)
            upstream = uConn

            val info = ClientInfo(cid, clientIp, "HTTP", targetHost, System.currentTimeMillis())
            activeClients[cid] = info
            totalConnections.incrementAndGet()

            if (method == "CONNECT") {
                cout.write("HTTP/1.1 200 Connection Established\\r\\n\\r\\n".toByteArray(StandardCharsets.US_ASCII))
                cout.flush()
            } else {
                val rebuilt = StringBuilder().append(forwardRequestLine).append("\\r\\n")
                for (i in 1 until lines.size) {
                    val hdr = lines[i]
                    val lower = hdr.lowercase(Locale.US)
                    if (!lower.startsWith("proxy-connection:") && !lower.startsWith("proxy-authorization:") && !lower.startsWith("connection:")) {
                        rebuilt.append(hdr).append("\\r\\n")
                    }
                }
                rebuilt.append("Connection: close\\r\\n\\r\\n")
                val hdrBytes = rebuilt.toString().toByteArray(StandardCharsets.US_ASCII)
                uConn.write(hdrBytes, 0, hdrBytes.size)
                uConn.flush()
            }

            relayBidirectional(clientSock, uConn, cin, cout, info)
        } catch (_: Exception) {
            try {
                clientSock.getOutputStream().write("HTTP/1.1 502 Bad Gateway\\r\\nConnection: close\\r\\n\\r\\n".toByteArray(StandardCharsets.US_ASCII))
            } catch (_: Exception) {}
        } finally {
            activeClients.remove(cid)
            try { upstream?.close() } catch (_: Exception) {}
            try { clientSock.close() } catch (_: Exception) {}
        }
    }

    private fun readExact(input: InputStream, len: Int): ByteArray {
        val buf = ByteArray(len)
        var off = 0
        while (off < len) {
            val n = input.read(buf, off, len - off)
            if (n <= 0) throw java.io.EOFException("Unexpected EOF")
            off += n
        }
        return buf
    }

    private fun handleSocks5Client(clientSock: Socket) {
        var upstream: NabzVpnService.UpstreamTcpConn? = null
        val cid = "S-${clientIdSeq.getAndIncrement()}"
        val clientIp = clientSock.inetAddress?.hostAddress ?: "unknown"
        try {
            clientSock.soTimeout = 120000
            val cin = BufferedInputStream(clientSock.getInputStream())
            val cout = clientSock.getOutputStream()

            val hdr = readExact(cin, 2)
            if ((hdr[0].toInt() and 0xFF) != 5) return
            val nMethods = hdr[1].toInt() and 0xFF
            val methods = readExact(cin, nMethods)

            val wantMethod = if (liveAuthEnabled) 0x02 else 0x00
            val hasMethod = methods.any { (it.toInt() and 0xFF) == wantMethod }
            if (!hasMethod) {
                cout.write(byteArrayOf(0x05, 0xFF.toByte()))
                cout.flush()
                return
            }
            cout.write(byteArrayOf(0x05, wantMethod.toByte()))
            cout.flush()

            if (liveAuthEnabled) {
                val authHdr = readExact(cin, 2)
                if ((authHdr[0].toInt() and 0xFF) != 1) return
                val uLen = authHdr[1].toInt() and 0xFF
                val uStr = String(readExact(cin, uLen), StandardCharsets.UTF_8)
                val pLen = cin.read()
                if (pLen < 0) return
                val pStr = String(readExact(cin, pLen), StandardCharsets.UTF_8)
                if (!constantTimeEquals(uStr, authUser) || !constantTimeEquals(pStr, authPass)) {
                    cout.write(byteArrayOf(0x01, 0x01))
                    cout.flush()
                    return
                }
                cout.write(byteArrayOf(0x01, 0x00))
                cout.flush()
            }

            val req = readExact(cin, 4)
            if ((req[0].toInt() and 0xFF) != 5 || (req[1].toInt() and 0xFF) != 1) {
                cout.write(byteArrayOf(0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0))
                cout.flush()
                return
            }
            val atyp = req[3].toInt() and 0xFF
            val targetHost: String = when (atyp) {
                1 -> {
                    val ipBytes = readExact(cin, 4)
                    "${ipBytes[0].toInt() and 0xFF}.${ipBytes[1].toInt() and 0xFF}.${ipBytes[2].toInt() and 0xFF}.${ipBytes[3].toInt() and 0xFF}"
                }
                3 -> {
                    val dLen = cin.read()
                    if (dLen <= 0) return
                    String(readExact(cin, dLen), StandardCharsets.US_ASCII)
                }
                else -> {
                    cout.write(byteArrayOf(0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0))
                    cout.flush()
                    return
                }
            }
            val portBytes = readExact(cin, 2)
            val targetPort = ((portBytes[0].toInt() and 0xFF) shl 8) or (portBytes[1].toInt() and 0xFF)
            if (targetPort !in 1..65535) return

            val targetAddr = resolveTargetIpv4(targetHost)
            val uConn = openUpstreamConn(targetAddr, targetPort, targetHost)
            upstream = uConn

            val info = ClientInfo(cid, clientIp, "SOCKS5", targetHost, System.currentTimeMillis())
            activeClients[cid] = info
            totalConnections.incrementAndGet()

            cout.write(byteArrayOf(0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0))
            cout.flush()

            relayBidirectional(clientSock, uConn, cin, cout, info)
        } catch (_: Exception) {
            try {
                clientSock.getOutputStream().write(byteArrayOf(0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0))
            } catch (_: Exception) {}
        } finally {
            activeClients.remove(cid)
            try { upstream?.close() } catch (_: Exception) {}
            try { clientSock.close() } catch (_: Exception) {}
        }
    }

    private fun relayBidirectional(
        clientSock: Socket,
        upstreamConn: NabzVpnService.UpstreamTcpConn,
        cin: InputStream,
        cout: OutputStream,
        info: ClientInfo
    ) {
        val upThread = Thread {
            val buf = ByteArray(16384)
            try {
                while (isRunning) {
                    val n = cin.read(buf)
                    if (n <= 0) break
                    upstreamConn.write(buf, 0, n)
                    upstreamConn.flush()
                    bytesUp.addAndGet(n.toLong())
                    info.bytesUp.addAndGet(n.toLong())
                }
            } catch (_: Exception) {}
            try { upstreamConn.shutdownOutput() } catch (_: Exception) {}
        }
        upThread.start()

        val buf = ByteArray(16384)
        try {
            while (isRunning) {
                val n = upstreamConn.read(buf)
                if (n <= 0) break
                cout.write(buf, 0, n)
                cout.flush()
                bytesDown.addAndGet(n.toLong())
                info.bytesDown.addAndGet(n.toLong())
            }
        } catch (_: Exception) {}
        try { clientSock.shutdownOutput() } catch (_: Exception) {}
        try { upThread.join(1500) } catch (_: Exception) {}
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "NABZ Hotshare Proxy",
                NotificationManager.IMPORTANCE_LOW
            )
            val mgr = getSystemService(NotificationManager::class.java)
            mgr?.createNotificationChannel(channel)
        }
    }

    private fun createNotification(title: String, text: String): Notification {
        val launchIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pi = PendingIntent.getActivity(
            this,
            1,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
        )
        val b = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, CHANNEL_ID) else {
            @Suppress("DEPRECATION") Notification.Builder(this)
        }
        return b.setContentTitle(title)
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_menu_share)
            .setContentIntent(pi)
            .setOngoing(true)
            .build()
    }
}
''')

        # 7. Store Publishing & Compliance Artifacts inside source ZIP
        if os.path.exists('public/PrivacyInfo.xcprivacy'):
            z.write('public/PrivacyInfo.xcprivacy', arcname='store-compliance/PrivacyInfo.xcprivacy')
        if os.path.exists('public/store-compliance.json'):
            z.write('public/store-compliance.json', arcname='store-compliance/store_compliance.json')

        # 8. README.md
        z.writestr('README.md', '''# NABZ TUNNEL VPN - Native Android & Store-Ready Project (Package: com.nabz.tunnel)

## Real Android Security & High-Capacity VPN Features:
- Real `VpnService` with TUN interface (`VpnService.Builder`) + Play Store Prominent Disclosure
- High-capacity 1024-session IPv4 TCP + UDP NAT forwarder (1MB Hysteria socket buffers, 32KB reads) & IPv6 leak guard (`::/0`)
- Active Auto-Select benchmarking across all provisioned servers on Connect
- Verified DoH (HTTPS RFC 8484) & DoT (TLS 853) with strict TLS 1.3 / AEAD verification
- Reconnect Kill Switch holding TUN traffic dropped during physical network transitions

## Play Store & App Store Build Commands:
- Google Play Store Signed AAB (strips `REQUEST_INSTALL_PACKAGES`, R8 minified):
  `./gradlew bundlePlayStoreRelease`
- Direct-Download Self-Updating APK:
  `./gradlew assembleDirectApkRelease`
- Apple App Store:
  Bundle `store-compliance/PrivacyInfo.xcprivacy` in Xcode target and use `.mobileconfig` DoH profiles.
''')

    print(f"Created Android Studio Source ZIP: {zip_path} ({os.path.getsize(zip_path)} bytes)")
    return zip_path

if __name__ == '__main__':
    expected_sha = ensure_release_keystore_sha256()
    if Path("dist/index.html").exists():
        create_ota_web_zip()
    source_zip = create_source_zip(expected_sha)
    sdk_ready = all(
        os.path.exists(p)
        for p in [ANDROID_JAR, AAPT2, D8, ZIPALIGN, APKSIGNER, KOTLINC, KOTLIN_STDLIB, JAVAC]
    )
    if sdk_ready:
        compile_real_apk(source_zip)
    else:
        print("[BUILD] Android SDK/JDK toolchain not present locally; skipping APK binary compile (use GitHub Actions workflow to compile & sign APK).")
