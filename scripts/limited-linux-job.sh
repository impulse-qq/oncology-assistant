#!/usr/bin/env bash
# Optional maintainer wrapper for one local build, test or evaluation job.
# Docker daemon workloads need their own container limits.
set -euo pipefail
if (( $# == 0 )); then
  echo "Usage: $0 command [args...]" >&2
  exit 2
fi
runtime=${XDG_RUNTIME_DIR:?A systemd user session is required}
exec 9>"$runtime/oncology-assistant-heavy.lock"
flock -n 9 || { echo "Another guarded job is running" >&2; exit 75; }
available=$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)
if (( available < 5670000 )); then
  echo "Low memory headroom ($available KiB available). Retry when other work is finished." >&2
  exit 76
fi
export CARGO_BUILD_JOBS=1 GOMAXPROCS=2 RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2
export NODE_OPTIONS="${NODE_OPTIONS:-} --max-old-space-size=3072"
exec systemd-run --user --scope --quiet --expand-environment=no \
  --property MemoryMax=3840M --property MemorySwapMax=128M \
  --property CPUQuota=300% --property TasksMax=384 -- \
  bash -eu -c '
    group="/sys/fs/cgroup$(sed -n "s/^0:://p" /proc/self/cgroup)"
    # Do not fall back to an unbounded process if control-group delegation is missing.
    [[ -r "$group/memory.max" && -r "$group/memory.swap.max" ]] || {
      echo "A delegated cgroup v2 memory controller is required" >&2; exit 77;
    }
    ram=$(cat "$group/memory.max")
    swap=$(cat "$group/memory.swap.max")
    if [[ $ram == max || $swap == max ]] || (( ram > 4026531840 || swap > 134217728 )); then
      echo "Memory limits were not applied to this scope" >&2
      exit 77
    fi
    exec nice -n 10 "$@"
  ' limited-linux-job "$@"
