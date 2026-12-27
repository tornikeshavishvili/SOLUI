param(
    [Parameter(Mandatory, ParameterSetName = 'Key')]
    [ValidateSet('Return', 'Escape', 'ControlHome', 'HeadingLevelOne', 'HeadingLevelTwo', 'HeadingNext', 'HeadingPrevious', 'Tab', 'ShiftTab')]
    [string]$Key,
    [Parameter(Mandatory, ParameterSetName = 'Focus')]
    [string]$Title
)

$ErrorActionPreference = 'Stop'
if ($PSCmdlet.ParameterSetName -eq 'Key') {
    Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Threading;

public static class SoluiDesktopKeyboard
{
    [StructLayout(LayoutKind.Sequential)]
    private struct Keyboard
    {
        public ushort VirtualKey;
        public ushort ScanCode;
        public uint Flags;
        public uint Time;
        public UIntPtr Extra;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Mouse
    {
        public int X;
        public int Y;
        public uint Data;
        public uint Flags;
        public uint Time;
        public UIntPtr Extra;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct Payload
    {
        [FieldOffset(0)] public Keyboard Keyboard;
        [FieldOffset(0)] public Mouse Mouse;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Input
    {
        public uint Type;
        public Payload Payload;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint count, Input[] inputs, int size);

    private static Input Key(ushort virtualKey, uint flags)
    {
        return new Input {
            Type = 1,
            Payload = new Payload { Keyboard = new Keyboard { VirtualKey = virtualKey, Flags = flags } }
        };
    }

    private static void Send(params Input[] events)
    {
        if (SendInput((uint)events.Length, events, Marshal.SizeOf(typeof(Input))) != events.Length)
            throw new Win32Exception(Marshal.GetLastWin32Error());
    }

    public static void Press(ushort virtualKey, ushort modifier)
    {
        const uint keyUp = 2;
        uint extended = virtualKey == 0x24 ? 1u : 0u;
        if (modifier == 0)
        {
            Send(Key(virtualKey, extended), Key(virtualKey, extended | keyUp));
            return;
        }
        // Keep the modifier held while the screen reader processes the chord.
        Send(Key(modifier, 0));
        try
        {
            Thread.Sleep(35);
            Send(Key(virtualKey, extended), Key(virtualKey, extended | keyUp));
            Thread.Sleep(75);
        }
        finally
        {
            Send(Key(modifier, keyUp));
        }
    }
}
'@
    $keys = @{
        Return = 0x0D; Escape = 0x1B; ControlHome = 0x24; HeadingLevelOne = 0x31; HeadingLevelTwo = 0x32
        HeadingNext = 0x48; HeadingPrevious = 0x48; Tab = 0x09; ShiftTab = 0x09
    }
    $modifiers = @{ ControlHome = 0x11; HeadingPrevious = 0xA0; ShiftTab = 0xA0 }
    [SoluiDesktopKeyboard]::Press($keys[$Key], [System.UInt16]$modifiers[$Key])
} else {
    $shell = New-Object -ComObject WScript.Shell
    if (-not $shell.AppActivate($Title)) { throw "The browser window could not be activated: $Title" }
}
