param(
    [Parameter(Mandatory, ParameterSetName = 'Key')]
    [ValidateSet('Return', 'Escape', 'ControlHome', 'HeadingLevelOne', 'HeadingLevelTwo', 'HeadingNext', 'HeadingPrevious', 'Tab', 'ShiftTab')]
    [string]$Key,
    [Parameter(Mandatory, ParameterSetName = 'Key')]
    [long]$WindowHandle,
    [Parameter(Mandatory, ParameterSetName = 'Focus')]
    [string]$Title
)

$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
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

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr window, StringBuilder text, int maxCount);

    public static long FindForeground(string expectedTitle)
    {
        var window = GetForegroundWindow();
        var title = new StringBuilder(512);
        GetWindowText(window, title, title.Capacity);
        return title.ToString().StartsWith(expectedTitle, StringComparison.Ordinal) ? window.ToInt64() : 0;
    }

    private static void RequireForeground(long window)
    {
        if (window == 0 || GetForegroundWindow().ToInt64() != window)
            throw new InvalidOperationException("The test browser must be in the foreground before sending keys.");
    }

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

    public static void Press(long window, ushort virtualKey, ushort modifier)
    {
        RequireForeground(window);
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
            RequireForeground(window);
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
if ($PSCmdlet.ParameterSetName -eq 'Key') {
    $keys = @{
        Return = 0x0D; Escape = 0x1B; ControlHome = 0x24; HeadingLevelOne = 0x31; HeadingLevelTwo = 0x32
        HeadingNext = 0x48; HeadingPrevious = 0x48; Tab = 0x09; ShiftTab = 0x09
    }
    $modifiers = @{ ControlHome = 0x11; HeadingPrevious = 0xA0; ShiftTab = 0xA0 }
    [SoluiDesktopKeyboard]::Press($WindowHandle, $keys[$Key], [System.UInt16]$modifiers[$Key])
} else {
    $shell = New-Object -ComObject WScript.Shell
    for ($attempt = 0; $attempt -lt 10; $attempt++) {
        $handle = [SoluiDesktopKeyboard]::FindForeground($Title)
        if ($handle) { return $handle }
        [void]$shell.AppActivate($Title)
        Start-Sleep -Milliseconds 100
    }
    throw 'The browser window could not be activated. Use an idle desktop for the audit.'
}
