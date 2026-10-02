import os
import glob
import shutil
import subprocess
import re

TARGET_URL = "file:///android_asset/dist/index.html"
APP_NAME = "NABZ TUNNEL VPN"

def main():
    print("[1/7] Copying compiled web application into APK assets...")
    # Ensure assets directory exists in decompiled source
    os.makedirs("/tmp/apk-source/assets/dist", exist_ok=True)
    
    # Copy all files from dist into both assets/ and assets/dist/ (excluding apk/zip binaries)
    for item in os.listdir("dist"):
        if item.endswith('.apk') or item.endswith('.idsig') or item.endswith('.zip'):
            continue
        s = os.path.join("dist", item)
        d_root = os.path.join("/tmp/apk-source/assets", item)
        d_dist = os.path.join("/tmp/apk-source/assets/dist", item)
        if os.path.isdir(s):
            if os.path.exists(d_root):
                shutil.rmtree(d_root)
            if os.path.exists(d_dist):
                shutil.rmtree(d_dist)
            shutil.copytree(s, d_root)
            shutil.copytree(s, d_dist)
        else:
            shutil.copy2(s, d_root)
            shutil.copy2(s, d_dist)
    print("  Copied complete offline application bundle to assets/ and assets/dist/")

    # 2. Update Smali files with the local asset URL & File Access permissions
    print("[2/7] Patching Smali files for offline file:///android_asset loading...")
    main_smali = "/tmp/apk-source/smali_classes3/io/github/webviewtemplate/MainActivity.smali"
    if os.path.exists(main_smali):
        with open(main_smali, 'r', encoding='utf-8') as f:
            content = f.read()

        # Replace any prior URLs with local file URL
        content = re.sub(
            r'const-string v2, "(?:https?://[^"]+|file://[^"]+)"',
            f'const-string v2, "{TARGET_URL}"',
            content
        )
        content = re.sub(
            r'\.field private static final HOME_URL:Ljava/lang/String; = "[^"]+"',
            f'.field private static final HOME_URL:Ljava/lang/String; = "{TARGET_URL}"',
            content
        )

        # Ensure WebSettings enables file access
        file_access_code = """    invoke-virtual {v2, v8}, Landroid/webkit/WebSettings;->setDomStorageEnabled(Z)V
    invoke-virtual {v2, v8}, Landroid/webkit/WebSettings;->setAllowFileAccess(Z)V
    invoke-virtual {v2, v8}, Landroid/webkit/WebSettings;->setAllowContentAccess(Z)V
    invoke-virtual {v2, v8}, Landroid/webkit/WebSettings;->setAllowFileAccessFromFileURLs(Z)V
    invoke-virtual {v2, v8}, Landroid/webkit/WebSettings;->setAllowUniversalAccessFromFileURLs(Z)V"""

        if "setAllowUniversalAccessFromFileURLs" not in content:
            content = content.replace(
                "    invoke-virtual {v2, v8}, Landroid/webkit/WebSettings;->setDomStorageEnabled(Z)V",
                file_access_code
            )

        with open(main_smali, 'w', encoding='utf-8') as f:
            f.write(content)
        print("  Patched MainActivity.smali with file:///android_asset & full WebSettings permissions")

    # Update BuildConfig.smali
    b_smali = "/tmp/apk-source/smali_classes3/io/github/webviewtemplate/BuildConfig.smali"
    if os.path.exists(b_smali):
        with open(b_smali, 'r', encoding='utf-8') as f:
            b_content = f.read()
        b_content = re.sub(
            r'\.field public static final HOME_URL:Ljava/lang/String; = "[^"]+"',
            f'.field public static final HOME_URL:Ljava/lang/String; = "{TARGET_URL}"',
            b_content
        )
        with open(b_smali, 'w', encoding='utf-8') as f:
            f.write(b_content)

    # 3. Update app name in all strings.xml
    print("[3/7] Customizing strings.xml...")
    strings_files = glob.glob("/tmp/apk-source/res/values*/strings.xml")
    for s_path in strings_files:
        with open(s_path, 'r', encoding='utf-8') as f:
            content = f.read()
        content = re.sub(r'<string name="app_name">.*?</string>', f'<string name="app_name">{APP_NAME}</string>', content)
        with open(s_path, 'w', encoding='utf-8') as f:
            f.write(content)
    print(f"  Updated app name in {len(strings_files)} strings.xml files")

    # 4. Replace icons
    print("[4/7] Replacing launcher icons...")
    icon_source = "public/pwa-512x512.png"
    if os.path.exists(icon_source):
        for root, dirs, files in os.walk("/tmp/apk-source/res"):
            for f in files:
                if f.startswith("ic_launcher") and f.endswith(".png"):
                    target_file = os.path.join(root, f)
                    shutil.copyfile(icon_source, target_file)
        print("  Replaced all ic_launcher icons with NABZ logo")

    # 5. Rebuild APK using apktool
    print("[5/7] Rebuilding APK with apktool...")
    unaligned_apk = "/tmp/nabz-unaligned.apk"
    if os.path.exists(unaligned_apk):
        os.remove(unaligned_apk)
    
    cmd_build = ["apktool", "b", "/tmp/apk-source", "-o", unaligned_apk]
    res = subprocess.run(cmd_build, capture_output=True, text=True)
    if res.returncode != 0:
        print("Apktool build failed:\n", res.stderr)
        raise RuntimeError("Apktool build failed")
    print(f"  Built unaligned APK: {unaligned_apk} ({os.path.getsize(unaligned_apk)} bytes)")

    # 6. Zipalign the APK
    print("[6/7] Aligning APK with zipalign...")
    aligned_apk = "/tmp/nabz-aligned.apk"
    if os.path.exists(aligned_apk):
        os.remove(aligned_apk)
    cmd_align = ["zipalign", "-v", "-p", "4", unaligned_apk, aligned_apk]
    res_align = subprocess.run(cmd_align, capture_output=True, text=True)
    if res_align.returncode != 0:
        print("Zipalign failed:\n", res_align.stderr)
        raise RuntimeError("Zipalign failed")
    print(f"  Aligned APK: {aligned_apk} ({os.path.getsize(aligned_apk)} bytes)")

    # 7. Sign APK with apksigner
    print("[7/7] Cryptographically signing APK with v2/v3 signatures...")
    os.makedirs("public", exist_ok=True)
    os.makedirs("dist", exist_ok=True)
    final_apk = "public/nabz-tunnel-vpn.apk"
    if os.path.exists(final_apk):
        os.remove(final_apk)

    cmd_sign = [
        "apksigner", "sign",
        "--ks", "/tmp/debug.keystore",
        "--ks-pass", "pass:android",
        "--ks-key-alias", "androiddebugkey",
        "--key-pass", "pass:android",
        "--out", final_apk,
        aligned_apk
    ]
    res_sign = subprocess.run(cmd_sign, capture_output=True, text=True)
    if res_sign.returncode != 0:
        print("Apksigner failed:\n", res_sign.stderr)
        raise RuntimeError("Apksigner failed")

    # Copy to dist for production serving
    shutil.copyfile(final_apk, "dist/nabz-tunnel-vpn.apk")
    print(f"  Successfully signed APK: {final_apk} ({os.path.getsize(final_apk)} bytes)")

    # Verify signature
    res_verify = subprocess.run(["apksigner", "verify", "--verbose", final_apk], capture_output=True, text=True)
    print("\n--- APK VERIFICATION RESULTS ---")
    print(res_verify.stdout)

if __name__ == '__main__':
    main()
