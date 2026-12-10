import type { Kind, ResourceOf } from '../../k8s/schema';

export interface FormProps<K extends Kind> {
  value: ResourceOf<K>;
  onChange: (next: ResourceOf<K>) => void;
}
