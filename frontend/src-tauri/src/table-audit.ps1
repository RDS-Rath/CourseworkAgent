# Fixed table audit bundled into the app. The first stdin line is csv or tsv and
# the rest is file text, which is only ever read as data.
# Keep this file free of double quote characters: it travels as one -Command argument.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
    $buffer = New-Object System.IO.MemoryStream
    [Console]::OpenStandardInput().CopyTo($buffer)
    $utf8 = New-Object System.Text.UTF8Encoding($false, $true)
    $text = $utf8.GetString($buffer.ToArray())
    $split = $text.IndexOf([char]10)
    $mode = $text.Substring(0, $split)
    $text = $text.Substring($split + 1).TrimStart([char]0xFEFF)
    if ($mode -eq 'csv') { $delimiter = ','; $class = ',' }
    elseif ($mode -eq 'tsv') { $delimiter = [string][char]9; $class = '\t' }
    else { throw 'Unknown input mode.' }

    $quote = [string][char]34
    $lf = [string][char]10
    $cr = [string][char]13
    $crlf = $cr + $lf
    $pattern = New-Object System.Text.RegularExpressions.Regex(('\x22|' + $class + '|\r\n|\n|\r|[^\x22' + $class + '\r\n]+'))

    $issues = New-Object System.Collections.Generic.List[object]
    $issueCount = 0
    function Add-Issue($record, $line, $message) {
        $script:issueCount++
        if ($script:issues.Count -lt 20) {
            $script:issues.Add(@{ record = $record; line = $line; message = $message })
        }
    }
    function Get-Label($name) {
        if ($name.Length -gt 60) { $name.Substring(0, 60) + '...' } else { $name }
    }

    $field = New-Object System.Text.StringBuilder
    $row = New-Object System.Collections.Generic.List[string]
    $header = $null
    $empty = $null
    $records = 0
    $rows = 0
    $blankLines = 0
    $line = 1
    $start = 1
    $quoteLine = 1
    $quoted = $false
    $closed = $false
    $parsed = $true
    $match = $pattern.Match($text)

    while ($true) {
        if ($match.Success) {
            $token = $match.Value
            $match = $match.NextMatch()
        } elseif ($quoted) {
            Add-Issue ($records + 1) $quoteLine 'A quoted field is never closed. Checking stopped here.'
            $parsed = $false
            break
        } elseif ($row.Count -gt 0 -or $field.Length -gt 0 -or $closed) {
            $token = $lf
        } else {
            break
        }

        $newline = $token -ceq $lf -or $token -ceq $crlf -or $token -ceq $cr
        if ($quoted) {
            if ($token -ceq $quote) {
                if ($match.Success -and $match.Value -ceq $quote) {
                    [void]$field.Append($quote)
                    $match = $match.NextMatch()
                } else {
                    $quoted = $false
                    $closed = $true
                }
            } else {
                [void]$field.Append($token)
                if ($newline) { $line++ }
            }
        } elseif ($token -ceq $delimiter) {
            $row.Add($field.ToString())
            [void]$field.Clear()
            $closed = $false
        } elseif ($newline) {
            if ($row.Count -eq 0 -and $field.Length -eq 0 -and -not $closed) {
                $blankLines++
            } else {
                $row.Add($field.ToString())
                $records++
                if ($null -eq $header) {
                    $header = $row.ToArray()
                    $empty = New-Object int[] $header.Length
                    $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
                    for ($i = 0; $i -lt $header.Length; $i++) {
                        $name = $header[$i].Trim()
                        if ($name.Length -eq 0) { Add-Issue 1 $start ('Column ' + ($i + 1) + ' has no header name.') }
                        elseif (-not $seen.Add($name)) { Add-Issue 1 $start ('Column ' + ($i + 1) + ' repeats the header ' + (Get-Label $name) + '.') }
                    }
                } else {
                    $rows++
                    if ($row.Count -ne $header.Length) {
                        Add-Issue $records $start ('Expected ' + $header.Length + ' fields, found ' + $row.Count + '.')
                    } else {
                        for ($i = 0; $i -lt $header.Length; $i++) {
                            if ($row[$i].Length -eq 0) { $empty[$i]++ }
                        }
                    }
                }
                $row.Clear()
                [void]$field.Clear()
                $closed = $false
            }
            $line++
            $start = $line
        } elseif ($token -ceq $quote -and $field.Length -eq 0 -and -not $closed) {
            $quoted = $true
            $quoteLine = $line
        } else {
            if ($closed) {
                Add-Issue ($records + 1) $line 'Text follows a closing quote.'
                $closed = $false
            } elseif ($token -ceq $quote) {
                Add-Issue ($records + 1) $line 'A quote appears inside an unquoted field.'
            }
            [void]$field.Append($token)
        }
    }

    if ($parsed -and $null -eq $header) { Add-Issue 0 1 'The file has no records.' }

    $names = @()
    $emptyCells = New-Object System.Collections.Generic.List[object]
    $columns = 0
    if ($null -ne $header) {
        $columns = $header.Length
        $names = @($header | Select-Object -First 50 | ForEach-Object { Get-Label $_ })
        for ($i = 0; $i -lt $columns -and $emptyCells.Count -lt 50; $i++) {
            if ($empty[$i] -gt 0) {
                $emptyCells.Add(@{ column = $i + 1; name = (Get-Label $header[$i]); count = $empty[$i] })
            }
        }
    }

    $json = ConvertTo-Json -Compress -Depth 4 -InputObject @{
        runtimeVersion = $PSVersionTable.PSVersion.ToString()
        parsed = $parsed
        rows = $rows
        columns = $columns
        columnNames = $names
        emptyCells = $emptyCells.ToArray()
        blankLines = $blankLines
        issueCount = $issueCount
        issues = $issues.ToArray()
    }
    $bytes = $utf8.GetBytes($json)
    $output = [Console]::OpenStandardOutput()
    $output.Write($bytes, 0, $bytes.Length)
    $output.Flush()
    exit 0
} catch {
    [Console]::Error.WriteLine('Line ' + $_.InvocationInfo.ScriptLineNumber + ': ' + $_.Exception.Message)
    exit 1
}
