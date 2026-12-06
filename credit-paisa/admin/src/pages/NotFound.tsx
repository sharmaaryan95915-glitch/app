import { Compass } from 'lucide-react'
import { useLocation } from 'react-router'

import { ButtonLink, Card, EmptyState } from '../components/ui'

export default function NotFound() {
  const { pathname } = useLocation()
  return (
    <Card className="mt-6">
      <EmptyState
        icon={Compass}
        title="This page doesn't exist"
        action={
          <ButtonLink to="/" variant="ink">
            Go to the overview
          </ButtonLink>
        }
      >
        Nothing is at <span className="font-mono text-[12.5px]">{pathname}</span>. The link may be old, or the record may have been removed. Use the menu on the left to find what you need.
      </EmptyState>
    </Card>
  )
}
