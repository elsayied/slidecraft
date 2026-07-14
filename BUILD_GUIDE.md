# SlideCraft Compilation & Build Guide (Windows & Android)

This guide provides step-by-step instructions on how to compile, test, and package SlideCraft for **Android** and **Windows** targets. Since your development machine is running **Linux Mint** (based on Ubuntu/Debian), local compilation behaves differently for each target.

---

## Target 1: Android (Local Build on Linux Mint)

Tauri v2 supports compiling mobile applications directly. You can test and compile Android APKs locally on your Linux Mint machine.

### Prerequisites Setup

#### 1. Install Java JDK 17
Android builds require Java JDK 17:
```bash
sudo apt update
sudo apt install openjdk-17-jdk openjdk-17-jre
```
Verify the installation:
```bash
java -version
```

#### 2. Install Android Studio & SDK
1. Download and install **Android Studio** for Linux.
2. Open Android Studio, complete the setup wizard, and open the **SDK Manager** (Settings > Languages & Frameworks > Android SDK).
3. In **SDK Platforms**, install **Android 13.0 (Tiga/API 33)** and/or **Android 14.0 (UpsideDownCake/API 34)**.
4. In **SDK Tools**, check **Android SDK Command-line Tools**, **Android SDK Build-Tools**, and **NDK (Side-by-side)**. Under NDK, select version **25.2.9519653** (Tauri v2's recommended NDK release).

#### 3. Configure Environment Variables
Add the following to the bottom of your `~/.bashrc` (or `~/.zshrc` if using zsh):
```bash
# Android SDK Paths
export ANDROID_HOME=$HOME/Android/Sdk
export NDK_HOME=$ANDROID_HOME/ndk/25.2.9519653

# Add tools to PATH
export PATH=$PATH:$ANDROID_HOME/emulator
export PATH=$PATH:$ANDROID_HOME/platform-tools
export PATH=$PATH:$ANDROID_HOME/cmdline-tools/latest/bin
```
Reload your configuration:
```bash
source ~/.bashrc
```

#### 4. Add Rust Compilation Targets
Install the required mobile targets to your local Rust toolchain:
```bash
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
```

---

### Building the Android App

#### Step 1: Initialize the Android Target
Run the initialization wizard to create the native Android wrapper assets:
```bash
npm run tauri android init
```
*(This creates the `src-tauri/gen/android` folder)*

#### Step 2: Running Live Debugging
To run the app in real-time on a connected Android phone (with USB debugging enabled) or an active Emulator:
```bash
npm run tauri android dev
```

#### Step 3: Compiling the Release APK
To package the final standalone installer APK:
```bash
npm run tauri android build --apk
```
* **Output Path**: The compiled universal release APK will be generated at:  
  `src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk`
* You can copy this APK directly to any Android device to install and run SlideCraft!

---

## Target 2: Windows (Compilation Options)

Because Tauri builds native Windows desktop binaries using the Microsoft Visual C++ (MSVC) toolchain, compiling for Windows directly on Linux Mint is highly restricted due to compiler linker differences.

Here are the three methods to build the Windows `.msi` or `.exe` installers:

### Option A: GitHub Actions (Recommended, Fully Automated)
We have added a custom GitHub Action workflow at `.github/workflows/publish.yml`. This compiles the Windows binary in a dedicated Windows virtual machine in the cloud for free.

1. **Tag your release** in git:
   ```bash
   git tag -a v1.0.0 -m "Release v1.0.0"
   ```
2. **Push the tag** to your GitHub repository:
   ```bash
   git push origin v1.0.0
   ```
3. **Download Assets**: GitHub Actions will automatically start building the Windows installer and the Android APK in parallel, drafting a GitHub Release containing:
   * Standalone MSI installer (`.msi`)
   * Standalone NSIS executable (`.exe`)
   * Android APK (`.apk`)

---

### Option B: Local Windows Virtual Machine
1. Set up a Windows 10/11 Virtual Machine (using VirtualBox, VMware, or KVM).
2. Install **Node.js 20+**, **Rust** (via rustup), and **Git**.
3. Install **Visual Studio Build Tools 2022** (check "Desktop development with C++").
4. Clone the repository inside the VM and compile:
   ```bash
   npm install
   npm run tauri build
   ```
5. Find the installers under `src-tauri/target/release/bundle/msi/` and `src-tauri/target/release/bundle/nsis/`.

---

### Option C: Advanced Linux Cross-Compilation (Cargo-Xwin)
If you want to compile `.exe` binaries directly on Linux Mint without using Windows:

1. **Install Clang & LLD linkers**:
   ```bash
   sudo apt install clang lld
   ```
2. **Install cargo-xwin**:
   ```bash
   cargo install cargo-xwin
   ```
3. **Add the Windows target**:
   ```bash
   rustup target add x86_64-pc-windows-msvc
   ```
4. **Compile using xwin runner**:
   Set cargo to use `xwin` for linkers during the build phase:
   ```bash
   CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER=lld-link \
   cargo build --target x86_64-pc-windows-msvc
   ```
   *(Note: This compiles the binary but cannot package the `.msi` installer because the WiX Toolset is Windows-only. You will obtain a raw `.exe` file).*
