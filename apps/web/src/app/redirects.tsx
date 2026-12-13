import { Navigate, useSearchParams } from 'react-router';

export function ParaParticipantes() {
  const [params] = useSearchParams();
  const busca = new URLSearchParams(params);
  busca.set('aba', 'participantes');
  return <Navigate to={`/painel/ingressos?${busca.toString()}`} replace />;
}
