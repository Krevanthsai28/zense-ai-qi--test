$file = "c:\New format Perf-xi\zense-ai-qi-demo\frontend\src\modules\agent\perf-xi\components\greenfield\GreenfieldResults.tsx"
$content = [System.IO.File]::ReadAllText($file, [System.Text.Encoding]::UTF8)
$before = $content.Length

$emDash = [string][char]0x2014
$enDash = [string][char]0x2013
$warning = [string][char]0x26A0
$approxEqual = [string][char]0x2248
$rightArrow = [string][char]0x2192
$leftSingleQ = [string][char]0x2018
$rightSingleQ = [string][char]0x2019
$ellipsis = [string][char]0x2026
$nbsp = [string][char]0x00A0

$emDashMojibake = [string][char]0x00E2 + [string][char]0x20AC + [string][char]0x201D
$enDashMojibake = [string][char]0x00E2 + [string][char]0x20AC + [string][char]0x201C
$warningMojibake = [string][char]0x00E2 + [string][char]0x0161 + $nbsp
$warningMojibake2 = [string][char]0x00E2 + [string][char]0x0161
$approxMojibake = [string][char]0x00E2 + [string][char]0x2030 + [string][char]0x02C6
$arrowMojibake = [string][char]0x00E2 + [string][char]0x20AC + [string][char]0x00A2
$leftSQMojibake = [string][char]0x00E2 + [string][char]0x20AC + [string][char]0x0153
$rightSQMojibake = [string][char]0x00E2 + [string][char]0x20AC + [string][char]0x2122
$ellipsisMojibake = [string][char]0x00E2 + [string][char]0x20AC + [string][char]0x00A6

$content = $content.Replace($emDashMojibake, $emDash)
$content = $content.Replace($enDashMojibake, $enDash)
$content = $content.Replace($warningMojibake, $warning)
$content = $content.Replace($warningMojibake2, $warning)
$content = $content.Replace($approxMojibake, $approxEqual)
$content = $content.Replace($arrowMojibake, $rightArrow)
$content = $content.Replace($leftSQMojibake, $leftSingleQ)
$content = $content.Replace($rightSQMojibake, $rightSingleQ)
$content = $content.Replace($ellipsisMojibake, $ellipsis)

$after = $content.Length
[System.IO.File]::WriteAllText($file, $content, [System.Text.Encoding]::UTF8)
Write-Host "Done. Chars before: $before, after: $after, diff: $($before - $after)"
