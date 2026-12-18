'use client';

import { useParams } from 'next/navigation';
import { WoodEditor } from '@/components/wood/Editor';

export default function WoodPage() {
  const { id } = useParams<{ id: string }>();
  return <WoodEditor id={id} />;
}
