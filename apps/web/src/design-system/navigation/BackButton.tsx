import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router';
import { IconButton } from '../actions/IconButton';

/** Botão circular "Voltar": vai para `to` ou, sem destino, para a página anterior. */
export function BackButton({ to }: { to?: string }) {
  const navigate = useNavigate();
  return (
    <IconButton label="Voltar" icon={<ArrowLeft />} onClick={() => void (to ? navigate(to) : navigate(-1))} />
  );
}
