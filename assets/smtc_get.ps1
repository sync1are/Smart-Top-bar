# smtc_get.ps1 — Query Windows SMTC for current media session
# Requires Windows 10 1809+ and PowerShell 5.1+
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function WaitOp {
    param($op, [int]$timeoutMs = 3000)
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    # Status is a WinRT enum — compare via ToString() to avoid int/enum type mismatch
    while ($sw.ElapsedMilliseconds -lt $timeoutMs) {
        $s = $op.Status.ToString()
        if ($s -eq 'Completed') { return $op.GetResults() }
        if ($s -eq 'Canceled' -or $s -eq 'Error') { return $null }
        [System.Threading.Thread]::Sleep(20)
    }
    return $null
}

try {
    # IMPORTANT: the type literal must be on a SINGLE LINE — PowerShell parser
    # does not allow line breaks inside [...] type literals with ContentType=WindowsRuntime
    $null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]

    $manager = WaitOp ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync())

    if ($null -eq $manager) {
        Write-Output '{"available":false}'
        exit 0
    }

    $session = $manager.GetCurrentSession()

    if ($null -eq $session) {
        Write-Output '{"available":false}'
        exit 0
    }

    $props = WaitOp ($session.TryGetMediaPropertiesAsync())

    if ($null -eq $props) {
        Write-Output '{"available":false}'
        exit 0
    }

    $pb        = $session.GetPlaybackInfo()
    $isPlaying = ($pb.PlaybackStatus.ToString() -eq 'Playing')

    # Escape quotes in strings to keep JSON valid
    $title  = ([string]$props.Title).Replace('"', '\"')
    $artist = ([string]$props.Artist).Replace('"', '\"')
    $album  = ([string]$props.AlbumTitle).Replace('"', '\"')

    Write-Output "{`"available`":true,`"title`":`"$title`",`"artist`":`"$artist`",`"albumTitle`":`"$album`",`"isPlaying`":$(if($isPlaying){'true'}else{'false'})}"

} catch {
    $msg = $_.Exception.Message.Replace('"', '\"').Replace("`n", ' ')
    Write-Output "{`"available`":false,`"error`":`"$msg`"}"
}
