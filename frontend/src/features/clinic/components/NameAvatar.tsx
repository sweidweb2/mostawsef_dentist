import { cn } from 'cn'

import { Avatar, AvatarFallback } from '@/components/ui/avatar'

import { nameInitials } from './nameInitials'

type NameAvatarProps = {
  name: string
  size?: 'default' | 'sm' | 'lg'
  className?: string
}

/** A round badge with the name's initials, in the same colour for everyone. Decorative. */
export function NameAvatar({ name, size = 'default', className }: NameAvatarProps) {
  return (
    <Avatar size={size} aria-hidden className={cn('after:border-primary/20', className)}>
      <AvatarFallback className="bg-primary/10 text-xs font-semibold text-primary">
        {nameInitials(name)}
      </AvatarFallback>
    </Avatar>
  )
}
