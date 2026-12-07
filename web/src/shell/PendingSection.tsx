import { legacyHref, type Module, type Section } from '../nav/registry';

export function PendingSection({ module, section }: { module: Module; section: Section }) {
  const href = legacyHref(section);
  const separatePage = section.legacyAnchor.startsWith('/');
  return (
    <div className="pending">
      <h2 className="pending__title">{section.label}</h2>
      <dl className="pending__facts">
        <div>
          <dt>Estado</dt>
          <dd>Ainda no painel atual</dd>
        </div>
        <div>
          <dt>Origem</dt>
          <dd className="pending__path">{href}</dd>
        </div>
      </dl>
      <p className="pending__note">
        {separatePage
          ? `Esta seção de ${module.label} é uma página separada e ainda não foi migrada para esta interface.`
          : `Esta seção de ${module.label} ainda não foi migrada para esta interface. Os dados continuam disponíveis no painel atual.`}
      </p>
      <a className="pending__link" href={href}>
        Abrir no painel atual
      </a>
    </div>
  );
}
