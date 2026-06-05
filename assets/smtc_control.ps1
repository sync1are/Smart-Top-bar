# smtc_control.ps1
# Sends media key events via Win32 SendInput.
# Usage: powershell -File smtc_control.ps1 play|pause|next|previous

param([string]$Action)

Add-Type @"
using System;
using System.Runtime.InteropServices;

public class MediaKey {
    private const uint KEYEVENTF_KEYUP = 0x0002;

    [StructLayout(LayoutKind.Sequential)]
    private struct KEYBDINPUT {
        public ushort wVk;
        public ushort wScan;
        public uint   dwFlags;
        public uint   time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct INPUT {
        public uint       type;
        public KEYBDINPUT ki;
        [MarshalAs(UnmanagedType.ByValArray, SizeConst = 8)]
        public byte[]     padding;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    private static void Send(ushort vk) {
        var inputs = new INPUT[2];
        inputs[0].type    = 1;
        inputs[0].ki.wVk  = vk;
        inputs[1].type    = 1;
        inputs[1].ki.wVk  = vk;
        inputs[1].ki.dwFlags = KEYEVENTF_KEYUP;
        SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT)));
    }

    public static void PlayPause() { Send(0xB3); }
    public static void Next()      { Send(0xB0); }
    public static void Prev()      { Send(0xB1); }
    public static void Stop()      { Send(0xB2); }
}
"@

switch ($Action) {
    'play'     { [MediaKey]::PlayPause() }
    'pause'    { [MediaKey]::PlayPause() }
    'next'     { [MediaKey]::Next()      }
    'previous' { [MediaKey]::Prev()      }
    'stop'     { [MediaKey]::Stop()      }
}
