function toolbarGroup(className: string) {
 const group=document.createElement('div');group.className=`tool-group ${className}`;return group;
}

/** Reuse the existing commands in a responsive wrapping toolbar. */
export function compactToolbar(root:HTMLElement){
 const ribbon=root.querySelector<HTMLElement>('.ribbon')!,header=root.querySelector<HTMLElement>('.topbar')!,tools=root.querySelector<HTMLElement>('.document-tools')!;
 const xrs=toolbarGroup('toolbar-xrs');for(const id of ['review-unchanged','sticky-note-open','calculator','insert-size'])xrs.append(root.querySelector('#'+id)!);
 const copying=toolbarGroup('toolbar-copy');copying.append(root.querySelector('#copy-report')!);
 const files=toolbarGroup('toolbar-files');files.append(root.querySelector('#toggle-sidebar')!,root.querySelector('#open-report')!,root.querySelector('.save-menu')!);
 const zoom=toolbarGroup('toolbar-zoom');zoom.append(root.querySelector('.zoom-control')!);
 // The tab strip owns the + action. Keep the legacy node only for compatible automation.
 const legacyNewReport=root.querySelector<HTMLElement>('#new-report')!;legacyNewReport.hidden=true;
 const metadata=header.querySelector<HTMLElement>('.document-heading')!;metadata.classList.add('visually-hidden-metadata');metadata.append(legacyNewReport);
 ribbon.append(xrs,copying,files,zoom,metadata);header.remove();tools.remove();
}
