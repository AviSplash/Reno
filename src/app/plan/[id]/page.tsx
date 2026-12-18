'use client';

import { useParams } from 'next/navigation';
import { PlanEditor } from '@/components/plan/Editor';

export default function PlanPage() {
  const { id } = useParams<{ id: string }>();
  return <PlanEditor id={id} />;
}
