$src = 'C:\Users\golde\project A\renderer\style.css'
$tmp = 'C:\Users\golde\project A\renderer\style_tmp.css'
$lines = Get-Content $src
$keep = $lines[0..617]
$keep -join "`r`n" | Out-File $tmp -Encoding utf8
Copy-Item $tmp $src -Force
Remove-Item $tmp
Write-Host "Done. Lines kept: $($keep.Count)"
