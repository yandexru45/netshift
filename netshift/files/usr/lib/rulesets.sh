# shellcheck shell=ash
# Constructs and returns a ruleset tag using section, name, optional type, and a fixed postfix
get_ruleset_tag() {
    local section="$1"
    local name="$2"
    local type="$3"
    local postfix="ruleset"

    if [ -n "$type" ]; then
        echo "$section-$name-$type-$postfix"
    else
        echo "$section-$name-$postfix"
    fi
}

# Creates a new ruleset JSON file if it doesn't already exist
create_source_rule_set() {
    local ruleset_filepath="$1"

    if file_exists "$ruleset_filepath"; then
        return 3
    fi

    jq -n '{version: 3, rules: []}' > "$ruleset_filepath"
}

#######################################
# Patch a source ruleset JSON file for sing-box by appending a new ruleset object containing the provided key
# and value.
# Arguments:
#   filepath: path to the JSON file to patch
#   key: the ruleset key to insert (e.g., "ip_cidr")
#   value: a JSON array of values to assign to the key
# Example:
#   patch_source_ruleset_rules "/tmp/sing-box/ruleset.json" "ip_cidr" '["1.1.1.1","2.2.2.2"]'
#######################################
patch_source_ruleset_rules() {
    local filepath="$1"
    local key="$2"
    local value="$3"

    local tmpfile=$(mktemp)

    jq --arg key "$key" --argjson value "$value" \
        '( .rules | map(has($key)) | index(true) ) as $idx |
        if $idx != null then
            .rules[$idx][$key] = (.rules[$idx][$key] + $value | unique)
        else
            .rules += [{ ($key): $value }]
        end' "$filepath" > "$tmpfile"

    if [ $? -ne 0 ]; then
        rm -f "$tmpfile"
        return 1
    fi

    mv "$tmpfile" "$filepath"
}

# 0 when the core accepts every pattern of the file (one pattern per line).
domain_regex_file_is_valid() {
    local file="$1"
    local probe rc

    probe="$(mktemp)" || return 1
    jq -R -s '{version: 3, rules: [{domain_regex: (split("\n") | map(select(length > 0)))}]}' "$file" > "$probe" 2> /dev/null
    sing_box_oneshot rule-set match "$probe" "netshift-probe.invalid" > /dev/null 2>&1
    rc=$?
    rm -f "$probe"
    return "$rc"
}

# Prints the valid patterns of the file. A file the core refuses is halved until the broken
# patterns are found, so k broken ones in n cost about k*log2(n) probes (one process each),
# not n. DOMAIN_REGEX_DROPPED counts the broken patterns found; after
# DOMAIN_REGEX_MAX_DROPPED of them the rest of the list is not looked at (DOMAIN_REGEX_STOP).
_domain_regex_bisect() {
    local file="$1"
    local lines half

    [ -s "$file" ] || return 0
    [ "$DOMAIN_REGEX_STOP" = "1" ] && return 0

    if domain_regex_file_is_valid "$file"; then
        cat "$file"
        return 0
    fi

    lines="$(wc -l < "$file" | tr -d ' ')"
    if [ "$lines" -le 1 ]; then
        DOMAIN_REGEX_DROPPED=$((DOMAIN_REGEX_DROPPED + 1))
        if [ "$DOMAIN_REGEX_DROPPED" -gt "$DOMAIN_REGEX_MAX_DROPPED" ]; then
            DOMAIN_REGEX_STOP=1
            log "More than $DOMAIN_REGEX_MAX_DROPPED invalid domain regular expressions in a list: the rest of it is ignored" "warn" >&2
            return 0
        fi
        log "Ignoring domain regex '$(cat "$file")': it is not a valid regular expression" "warn" >&2
        return 0
    fi

    half=$(((lines + 1) / 2))
    sed -n "1,${half}p" "$file" > "$file.a"
    sed -n "$((half + 1)),\$p" "$file" > "$file.b"
    _domain_regex_bisect "$file.a"
    _domain_regex_bisect "$file.b"
    rm -f "$file.a" "$file.b"
}

# Drops the regular expressions that the core would refuse: one broken pattern
# would fail the whole configuration check and the service would not start.
# $1 - file with one pattern per line; prints the valid ones, one per line.
# Without the core the patterns cannot be checked and are all ignored (one warning).
validate_domain_regex_file() {
    local input="$1"
    local work

    [ -s "$input" ] || return 0

    if ! command -v sing-box > /dev/null 2>&1; then
        log "sing-box is not available: domain regular expressions cannot be checked and are ignored" "warn" >&2
        return 0
    fi

    if domain_regex_file_is_valid "$input"; then
        cat "$input"
        return 0
    fi

    DOMAIN_REGEX_DROPPED=0
    DOMAIN_REGEX_STOP=0
    work="$(mktemp -d)" || return 1
    cp "$input" "$work/all"
    _domain_regex_bisect "$work/all"
    rm -rf "$work"
}

# Appends the lines of a file (one JSON-string-safe value per line) to a source
# ruleset as the given key, in one jq call.
patch_source_ruleset_rules_from_file() {
    local ruleset_filepath="$1"
    local key="$2"
    local values_file="$3"
    local json_array

    [ -s "$values_file" ] || return 0
    json_array="$(jq -R -s -c 'split("\n") | map(select(length > 0))' "$values_file")"
    patch_source_ruleset_rules "$ruleset_filepath" "$key" "$json_array"
}

# Imports a plain domain list into a ruleset in chunks, validating entries. A bare
# domain becomes a domain_suffix rule; full:, keyword: and regex: entries (see
# domain_rule_normalize) become domain, domain_keyword and domain_regex rules.
# Domains are lowercased before validation (issue #52), so a mixed-case entry
# such as "Example.COM" becomes "example.com" instead of being dropped.
import_plain_domain_list_to_local_source_ruleset_chunked() {
    local work rc

    # the temporary files live in one directory that goes away whatever happens
    work="$(mktemp -d)" || return 1
    (
        trap 'rm -rf "$work"' EXIT INT TERM
        _import_plain_domain_list_into "$work" "$@"
    )
    rc=$?
    rm -rf "$work"
    return "$rc"
}

_import_plain_domain_list_into() {
    local work="$1"
    local plain_list_filepath="$2"
    local ruleset_filepath="$3"
    local chunk_size="${4:-1000}"

    local array count json_array entry
    local full_file="$work/full" keyword_file="$work/keyword" regex_file="$work/regex" valid_regex_file="$work/valid_regex"
    : > "$full_file"
    : > "$keyword_file"
    : > "$regex_file"
    count=0
    while IFS= read -r line; do
        line=$(printf '%s\n' "$line" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')

        [ -z "$line" ] && continue

        if ! entry="$(domain_rule_normalize "$line")"; then
            log "'$line' is not a valid domain" "debug"
            continue
        fi

        case "$entry" in
        full:*)
            printf '%s\n' "${entry#full:}" >> "$full_file"
            continue
            ;;
        keyword:*)
            printf '%s\n' "${entry#keyword:}" >> "$keyword_file"
            continue
            ;;
        regex:*)
            printf '%s\n' "${entry#regex:}" >> "$regex_file"
            continue
            ;;
        esac
        line="$entry"

        if [ -z "$array" ]; then
            array="$line"
        else
            array="$array,$line"
        fi

        count=$((count + 1))

        if [ "$count" = "$chunk_size" ]; then
            log "Adding $count elements to rule set at $ruleset_filepath" "debug"
            json_array="$(comma_string_to_json_array "$array")"
            patch_source_ruleset_rules "$ruleset_filepath" "domain_suffix" "$json_array"
            array=""
            count=0
        fi
    done < "$plain_list_filepath"

    if [ -n "$array" ]; then
        log "Adding $count elements to rule set at $ruleset_filepath" "debug"
        json_array="$(comma_string_to_json_array "$array")"
        patch_source_ruleset_rules "$ruleset_filepath" "domain_suffix" "$json_array"
    fi

    patch_source_ruleset_rules_from_file "$ruleset_filepath" "domain" "$full_file"
    patch_source_ruleset_rules_from_file "$ruleset_filepath" "domain_keyword" "$keyword_file"
    validate_domain_regex_file "$regex_file" > "$valid_regex_file"
    patch_source_ruleset_rules_from_file "$ruleset_filepath" "domain_regex" "$valid_regex_file"
}

# Imports a plain IPv4/CIDR list into a ruleset in chunks, validating entries and appending them as ip_cidr rules
import_plain_subnet_list_to_local_source_ruleset_chunked() {
    local plain_list_filepath="$1"
    local ruleset_filepath="$2"
    local chunk_size="${3:-1000}"

    local array count json_array
    count=0
    while IFS= read -r line; do
        line=$(printf '%s\n' "$line" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')

        [ -z "$line" ] && continue

        if ! is_ipv4 "$line" && ! is_ipv4_cidr "$line"; then
            log "'$line' is not IPv4 or IPv4 CIDR" "debug"
            continue
        fi

        if [ -z "$array" ]; then
            array="$line"
        else
            array="$array,$line"
        fi

        count=$((count + 1))

        if [ "$count" = "$chunk_size" ]; then
            log "Adding $count elements to ruleset at $ruleset_filepath" "debug"
            json_array="$(comma_string_to_json_array "$array")"
            patch_source_ruleset_rules "$ruleset_filepath" "ip_cidr" "$json_array"
            array=""
            count=0
        fi
    done < "$plain_list_filepath"

    if [ -n "$array" ]; then
        log "Adding $count elements to ruleset at $ruleset_filepath" "debug"
        json_array="$(comma_string_to_json_array "$array")"
        patch_source_ruleset_rules "$ruleset_filepath" "ip_cidr" "$json_array"
    fi
}

# Determines the ruleset format based on the file extension (json → source, srs → binary)
get_ruleset_format_by_file_extension() {
    local file_extension="$1"

    local format
    case "$file_extension" in
    json) format="source" ;;
    srs) format="binary" ;;
    *)
        log "Unsupported file extension: .$file_extension" "error"
        return 1
        ;;
    esac

    echo "$format"
}

# Decompiles a sing-box SRS binary file into a JSON ruleset file
decompile_binary_ruleset() {
    local binary_filepath="$1"
    local output_filepath="$2"

    log "Decompiling $binary_filepath to $output_filepath" "debug"
    if ! sing_box_oneshot rule-set decompile "$binary_filepath" -o "$output_filepath"; then
        log "Decompilation command failed for $binary_filepath" "error"
        return 1
    fi
}

# Extracts all ip_cidr entries from a JSON ruleset file and writes them to an output file.
# Supports both flat rules and non-inverted logical OR rules, and scalar or array ip_cidr.
extract_ip_cidr_from_json_ruleset_to_file() {
    local json_file="$1"
    local output_file="$2"

    log "Extracting ip_cidr entries from $json_file to $output_file" "debug"
    jq -r '
        def emit_cidrs:
            if type == "array" then .[] | strings
            elif type == "string" then .
            else empty end;
        def walk_rules:
            .[]? | objects | select((.invert // false) == false) |
            if .type == "logical" then
                if (.mode // "") == "or" then (.rules | walk_rules) else empty end
            else
                (.ip_cidr? | emit_cidrs)
            end;
        .rules | walk_rules
    ' "$json_file" > "$output_file"
}

# True when $1 is a syntactic http:// or https:// URL with a non-empty host and no whitespace.
custom_ruleset_url_is_valid() {
    local url="$1"
    local host

    case "$url" in
    "" | *[[:space:]]*) return 1 ;;
    http://* | https://*) ;;
    *) return 1 ;;
    esac

    host="${url#*://}"
    host="${host%%[/?#]*}"
    host="${host##*@}"
    case "$host" in
    \[*\]:*) host="${host#\[}"; host="${host%%\]*}" ;;
    \[*\]) host="${host#\[}"; host="${host%\]}" ;;
    *) host="${host%%:*}" ;;
    esac
    [ -n "$host" ]
}

# True when $1 points to a GitHub-hosted domain (used to allow non-GitHub custom
# rule-sets to update even when github.com is unreachable).
custom_ruleset_url_is_github() {
    local host

    host="$(printf '%s' "$(url_host_for_log "$1")" | tr 'A-Z' 'a-z')"
    case "$host" in
    github.com | *.github.com | githubusercontent.com | *.githubusercontent.com)
        return 0
        ;;
    esac
    return 1
}

# Extracts the lowercase file extension from a URL after stripping #fragment and ?query.
custom_ruleset_url_extension() {
    local clean="$1"

    clean="${clean%%#*}"
    clean="${clean%%\?*}"
    clean="$(printf '%s' "$clean" | tr 'A-Z' 'a-z')"
    url_get_file_extension "$clean"
}

# Parses a plain-text mixed domain/CIDR list into a sing-box v3 JSON ruleset in
# single-pass awk + one jq --rawfile call (zero per-line forks).
# Returns 1 if the file has non-comment content that yields zero valid entries
# (e.g. an HTML error page returned with HTTP 200).
custom_ruleset_parse_plain_to_json() {
    local plain_file="$1"
    local json_out="$2"
    local work stats non_comment valid rc

    work="$(mktemp -d)" || return 1
    : > "$work/suffix"
    : > "$work/full"
    : > "$work/keyword"
    : > "$work/regex"
    : > "$work/valid_regex"
    : > "$work/cidrs"

    stats="$(awk \
        -v f_suffix="$work/suffix" \
        -v f_full="$work/full" \
        -v f_kw="$work/keyword" \
        -v f_re="$work/regex" \
        -v f_cidr="$work/cidrs" '
        function valid_v4(addr,    o, i) {
            if (split(addr, o, ".") != 4) return 0
            for (i = 1; i <= 4; i++) {
                if (o[i] !~ /^(0|[1-9][0-9]*)$/ || length(o[i]) > 3 || o[i] + 0 > 255) return 0
            }
            return 1
        }
        function valid_hextets(part,    h, n, i) {
            if (part == "") return 0
            n = split(part, h, ":")
            for (i = 1; i <= n; i++) {
                if (h[i] !~ /^[0-9a-fA-F]+$/ || length(h[i]) > 4) return -1
            }
            return n
        }
        function valid_v6(addr,    dc, left, right, tail_v4, last_c, tail, nl, nr, i) {
            if (index(addr, ":") == 0) return 0
            if (addr !~ /^[0-9a-fA-F:.]+$/) return 0
            if (index(addr, ":::") > 0) return 0
            tail_v4 = 0
            if (index(addr, ".") > 0) {
                last_c = 0
                for (i = length(addr); i >= 1; i--) {
                    if (substr(addr, i, 1) == ":") { last_c = i; break }
                }
                if (last_c == 0) return 0
                tail = substr(addr, last_c + 1)
                if (!valid_v4(tail)) return 0
                tail_v4 = 2
                if (last_c >= 2 && substr(addr, last_c - 1, 2) == "::") {
                    addr = substr(addr, 1, last_c)
                } else {
                    addr = substr(addr, 1, last_c - 1)
                }
            }
            dc = index(addr, "::")
            if (dc > 0) {
                left = substr(addr, 1, dc - 1)
                right = substr(addr, dc + 2)
                if (index(right, "::") > 0) return 0
                if (substr(left, 1, 1) == ":" || substr(left, length(left), 1) == ":") return 0
                if (substr(right, 1, 1) == ":" || substr(right, length(right), 1) == ":") return 0
                nl = valid_hextets(left)
                nr = valid_hextets(right)
                if (nl < 0 || nr < 0) return 0
                return (nl + nr + tail_v4 <= 7)
            }
            if (substr(addr, 1, 1) == ":" || substr(addr, length(addr), 1) == ":") return 0
            nl = valid_hextets(addr)
            if (nl < 0) return 0
            return (nl + tail_v4 == 8)
        }
        function classify_cidr(s,    p, addr, pfx) {
            p = index(s, "/")
            if (p > 0) {
                addr = substr(s, 1, p - 1)
                pfx = substr(s, p + 1)
                if (index(pfx, "/") > 0) return ""
                if (pfx !~ /^(0|[1-9][0-9]*)$/) return ""
                if (valid_v4(addr) && length(pfx) <= 2 && pfx + 0 <= 32) return s
                if (valid_v6(addr) && length(pfx) <= 3 && pfx + 0 <= 128) return s
                return ""
            }
            if (valid_v4(s)) return s "/32"
            if (valid_v6(s)) return s "/128"
            return ""
        }
        function valid_domain(d) {
            if (length(d) < 1 || length(d) > 253) return 0
            if (d ~ /^[0-9]+$/) return 0
            return (d ~ /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/)
        }
        {
            gsub(/\r/, "")
            sub(/^[ \t]+/, "")
            if ($0 == "") next
            if (!first_seen) {
                first_seen = 1
                if (substr($0, 1, 1) == "<") {
                    html = 1
                    exit
                }
            }
            if (substr($0, 1, 1) == "#" || substr($0, 1, 2) == "//") next
            sub(/[ \t]+#.*$/, "")
            sub(/[ \t]+\/\/.*$/, "")
            sub(/[ \t]+$/, "")
            if ($0 == "") next
            non_comment++

            cidr = classify_cidr($0)
            if (cidr != "") {
                print cidr >> f_cidr
                valid++
                next
            }

            low = tolower($0)
            if (substr(low, 1, 5) == "full:") {
                val = substr(low, 6)
                if (valid_domain(val)) { print val >> f_full; valid++ }
                next
            }
            if (substr(low, 1, 7) == "domain:") {
                val = substr(low, 8)
                sub(/^\./, "", val)
                if (valid_domain(val)) { print val >> f_suffix; valid++ }
                next
            }
            if (substr(low, 1, 8) == "keyword:") {
                val = substr(low, 9)
                if (val != "" && val ~ /^[a-z0-9._-]+$/) { print val >> f_kw; valid++ }
                next
            }
            if (substr(low, 1, 6) == "regex:" || substr(low, 1, 7) == "regexp:") {
                val = substr($0, index($0, ":") + 1)
                if (val != "" && length(val) <= 256 && val !~ /[ \t,]/) { print val >> f_re; valid++ }
                next
            }

            val = low
            sub(/^\./, "", val)
            if (valid_domain(val)) {
                print val >> f_suffix
                valid++
            }
        }
        END {
            if (html) {
                print "1 0"
                exit
            }
            printf "%d %d\n", non_comment + 0, valid + 0
        }
    ' "$plain_file")"

    non_comment="${stats%% *}"
    valid="${stats#* }"
    if [ "${non_comment:-0}" -gt 0 ] && [ "${valid:-0}" -eq 0 ]; then
        rm -rf "$work"
        return 1
    fi

    if [ -s "$work/regex" ]; then
        validate_domain_regex_file "$work/regex" > "$work/valid_regex"
    fi

    jq -n -c \
        --rawfile suffix "$work/suffix" \
        --rawfile full "$work/full" \
        --rawfile keyword "$work/keyword" \
        --rawfile regex "$work/valid_regex" \
        --rawfile cidrs "$work/cidrs" '
        def lines($s): ($s | split("\n") | map(select(length > 0)) | unique);
        (lines($suffix)) as $ds
        | (lines($full)) as $dm
        | (lines($keyword)) as $dk
        | (lines($regex)) as $dr
        | (lines($cidrs)) as $ip
        | ({}
           + (if ($ds | length) > 0 then {domain_suffix: $ds} else {} end)
           + (if ($dm | length) > 0 then {domain: $dm} else {} end)
           + (if ($dk | length) > 0 then {domain_keyword: $dk} else {} end)
           + (if ($dr | length) > 0 then {domain_regex: $dr} else {} end)
          ) as $dom_rule
        | {
            version: 3,
            rules: (
                (if ($dom_rule | length) > 0 then [$dom_rule] else [] end) +
                (if ($ip | length) > 0 then [{ip_cidr: $ip}] else [] end)
            )
          }' > "$json_out"
    rc=$?
    rm -rf "$work"
    return "$rc"
}

# Converts a downloaded custom rule-set file (.srs, .json, or plain .lst/.txt)
# into a normalized sing-box JSON ruleset file at $3.
custom_ruleset_convert_raw_to_json() {
    local url="$1"
    local raw_file="$2"
    local json_out="$3"
    local ext magic

    ext="$(custom_ruleset_url_extension "$url")"
    case "$ext" in
    srs)
        decompile_binary_ruleset "$raw_file" "$json_out"
        return $?
        ;;
    json)
        if jq -e 'type == "object" and (.rules | type == "array")' "$raw_file" > /dev/null 2>&1; then
            cp "$raw_file" "$json_out"
            return $?
        fi
        log "Custom rule-set from $(redact_url_for_log "$url") is not a valid sing-box JSON ruleset" "warn"
        return 1
        ;;
    *)
        if jq -e 'type == "object" and (.rules | type == "array")' "$raw_file" > /dev/null 2>&1; then
            cp "$raw_file" "$json_out"
            return $?
        fi
        magic="$(head -c 3 "$raw_file" 2> /dev/null)"
        if [ "$magic" = "SRS" ]; then
            decompile_binary_ruleset "$raw_file" "$json_out"
            return $?
        fi
        custom_ruleset_parse_plain_to_json "$raw_file" "$json_out"
        return $?
        ;;
    esac
}

# Drops any invalid domain_regex entries from a JSON array of domain rules so a
# third-party broken regex cannot cause sing-box to reject a live reload.
custom_ruleset_sanitize_domain_regexes() {
    local rules_file="$1"
    local re_raw re_valid filtered

    jq -e 'any(.[]; has("domain_regex"))' "$rules_file" > /dev/null 2>&1 || return 0

    re_raw="$(mktemp)" || return 1
    re_valid="$(mktemp)" || { rm -f "$re_raw"; return 1; }
    filtered="$(mktemp)" || { rm -f "$re_raw" "$re_valid"; return 1; }

    jq -r '.[].domain_regex[]? | strings' "$rules_file" | sort -u > "$re_raw"
    validate_domain_regex_file "$re_raw" > "$re_valid"

    if jq -c --rawfile ok "$re_valid" '
        ($ok | split("\n") | map(select(length > 0))) as $valid
        | [ .[] |
            if has("domain_regex") then
                (.domain_regex |= map(select(. as $p | ($valid | index($p)) != null)))
                | if (.domain_regex | length) == 0 then del(.domain_regex) else . end
            else . end
            | select(length > 0)
          ]' "$rules_file" > "$filtered"; then
        mv -f "$filtered" "$rules_file"
    else
        rm -f "$filtered"
    fi
    rm -f "$re_raw" "$re_valid"
}

# Validates that a sing-box source JSON ruleset file ($1) parses cleanly under
# sing-box (rejecting invalid ip_cidr, malformed port_range, bad regex, etc.)
# before it can poison $TMP_RULESET_FOLDER and break future `sing-box check`.
custom_ruleset_validate_source_json() {
    local json_file="$1"

    if ! command -v sing-box > /dev/null 2>&1; then
        return 0
    fi
    sing_box_oneshot rule-set match -f source "$json_file" "netshift-probe.invalid" > /dev/null 2>&1
}

# Splits a sing-box JSON ruleset ($1) into:
#   $2 - compact JSON array of pure domain rules (safe for dns.rules on sing-box 1.14+)
#   $3 - compact JSON array of subnet/IP route rules (never enters dns.rules; empty if $5=0)
#   $4 - flat newline-delimited ip_cidr file appended for nftables (skipped if $5=0)
#   $5 - include_subnets (1 or 0)
# Pure Oniguruma-free jq: skips inverted rules, non-OR logical rules, and process/package rules,
# and NEVER emits empty {} rule objects. Validates extracted rules with sing-box before accepting.
custom_ruleset_extract_split() {
    local json_in="$1"
    local dom_out="$2"
    local sub_out="$3"
    local cidrs_out="$4"
    local include_subnets="${5:-1}"
    local probe_json

    jq -c '
        def norm_arr:
            if type == "array" then [.[] | strings | select(length > 0)]
            elif type == "string" then (if length > 0 then [.] else [] end)
            else [] end;
        def flatten_or:
            .[]? | objects | select((.invert // false) == false) |
            if .type == "logical" then
                if (.mode // "") == "or" then (.rules | flatten_or) else empty end
            else . end;
        def domain_rule:
            select(
                (has("process_name") or has("process_path") or has("process_path_regex") or has("package_name")
                 or has("network") or has("port") or has("port_range")
                 or has("source_ip_cidr") or has("source_port") or has("source_port_range")) | not
            ) |
            (
                (if has("domain") then {domain: (.domain | norm_arr)} else {} end) +
                (if has("domain_suffix") then {domain_suffix: (.domain_suffix | norm_arr)} else {} end) +
                (if has("domain_keyword") then {domain_keyword: (.domain_keyword | norm_arr)} else {} end) +
                (if has("domain_regex") then {domain_regex: (.domain_regex | norm_arr)} else {} end)
            ) | with_entries(select((.value | length) > 0)) | select(length > 0);
        [(.rules | flatten_or | domain_rule)]
    ' "$json_in" > "$dom_out" || return 1

    custom_ruleset_sanitize_domain_regexes "$dom_out"

    if [ "$include_subnets" -eq 1 ]; then
        jq -c '
            def norm_arr:
                if type == "array" then [.[] | strings | select(length > 0)]
                elif type == "string" then (if length > 0 then [.] else [] end)
                else [] end;
            def norm_num_arr:
                if type == "array" then [.[] | numbers]
                elif type == "number" then [.]
                else [] end;
            def flatten_or:
                .[]? | objects | select((.invert // false) == false) |
                if .type == "logical" then
                    if (.mode // "") == "or" then (.rules | flatten_or) else empty end
                else . end;
            def subnet_rule:
                select(has("ip_cidr")) |
                select((has("process_name") or has("process_path") or has("process_path_regex") or has("package_name")
                        or has("source_ip_cidr") or has("source_port") or has("source_port_range")) | not) |
                (.ip_cidr | norm_arr) as $cidrs |
                select(($cidrs | length) > 0) |
                ({ip_cidr: $cidrs}
                 + (if has("network") then {network: (.network | norm_arr)} else {} end)
                 + (if has("port") then {port: (.port | norm_num_arr)} else {} end)
                 + (if has("port_range") then {port_range: (.port_range | norm_arr)} else {} end))
                | with_entries(select((.value | length) > 0));
            [(.rules | flatten_or | subnet_rule)]
        ' "$json_in" > "$sub_out" || return 1
    else
        printf '[]\n' > "$sub_out"
    fi

    if command -v sing-box > /dev/null 2>&1; then
        probe_json="$(mktemp)" || return 1
        if ! jq -s -c '{version: 3, rules: (.[0] + .[1])}' "$dom_out" "$sub_out" > "$probe_json" 2> /dev/null ||
            ! custom_ruleset_validate_source_json "$probe_json"; then
            rm -f "$probe_json"
            return 1
        fi
        rm -f "$probe_json"
    fi

    if [ "$include_subnets" -eq 1 ]; then
        jq -r '.[].ip_cidr[]?' "$sub_out" >> "$cidrs_out"
    fi
}

# Merges newline-delimited JSON rule arrays ($1) into a valid sing-box v3 source
# ruleset and atomically moves it onto $2 (triggers sing-box fsnotify reload).
custom_ruleset_write_merged_json() {
    local chunks_jsonl="$1"
    local target_filepath="$2"
    local target_dir tmpfile

    target_dir="${target_filepath%/*}"
    mkdir -p "$target_dir" || return 1
    tmpfile="${target_filepath}.tmp.$$"

    if [ -s "$chunks_jsonl" ]; then
        if ! jq -s -c '{version: 3, rules: [.[][]]}' "$chunks_jsonl" > "$tmpfile" 2> /dev/null; then
            rm -f "$tmpfile"
            return 1
        fi
    else
        printf '{"version":3,"rules":[]}\n' > "$tmpfile"
    fi

    if [ ! -s "$tmpfile" ] || ! custom_ruleset_validate_source_json "$tmpfile"; then
        rm -f "$tmpfile"
        return 1
    fi

    mv -f "$tmpfile" "$target_filepath"
}
