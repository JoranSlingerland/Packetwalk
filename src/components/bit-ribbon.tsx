import type { Cidr } from '@/core/ip'
import { cn } from '@/lib/utils'

/**
 * Every bit of a prefix's network address, split where the prefix length
 * ends: network bits in the group colour, host bits quiet. IPv4 shows the
 * bits with each octet's value; IPv6 shows 8 groups of 16 with their hex.
 */
export function BitRibbon({ cidr }: { cidr: Cidr }) {
  const v4 = cidr.version === 4
  const bits = v4 ? 32 : 128
  const groupSize = v4 ? 8 : 16
  const groups = Array.from({ length: bits / groupSize }, (_, g) => {
    const shift = BigInt(bits - (g + 1) * groupSize)
    const value = Number((cidr.network >> shift) & ((1n << BigInt(groupSize)) - 1n))
    return { g, value, label: v4 ? String(value) : value.toString(16) }
  })

  return (
    <figure className="space-y-2">
      <div className={cn('flex flex-wrap gap-x-3 gap-y-3', !v4 && 'gap-x-2')}>
        {groups.map(({ g, value, label }) => (
          <div key={g} className="space-y-1">
            <div className="flex gap-px">
              {Array.from({ length: groupSize }, (_, i) => {
                const index = g * groupSize + i
                const isNetwork = index < cidr.prefix
                const bit = (value >> (groupSize - 1 - i)) & 1
                return (
                  <span
                    key={i}
                    className={cn(
                      'flex items-center justify-center font-mono transition-colors duration-150',
                      v4 ? 'h-8 w-[1.15rem] rounded-[3px] text-xs sm:w-6 sm:text-sm' : 'h-5 w-[0.4rem] rounded-[2px] sm:w-[0.5rem] 2xl:w-[0.6rem]',
                      isNetwork ? 'bg-(--group) text-white dark:text-black' : 'bg-foreground/10 text-muted-foreground',
                      // Mark the boundary inside a group.
                      index === cidr.prefix && i !== 0 && 'ml-1',
                    )}
                  >
                    {v4 ? bit : null}
                  </span>
                )
              })}
            </div>
            <div className={cn('text-center font-mono text-xs text-muted-foreground', groupSize === 8 ? '' : 'text-[0.7rem]')}>{label}</div>
          </div>
        ))}
      </div>
      <figcaption className="text-sm">
        <span className="font-semibold">/{cidr.prefix}</span>
        <span className="text-muted-foreground">
          : {cidr.prefix} network {cidr.prefix === 1 ? 'bit' : 'bits'}, {bits - cidr.prefix} host {bits - cidr.prefix === 1 ? 'bit' : 'bits'}
        </span>
      </figcaption>
    </figure>
  )
}
