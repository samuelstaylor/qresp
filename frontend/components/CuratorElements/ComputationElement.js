import { useContext } from "react";

import ComputationForm from "../CuratorForms/ComputationForm";
import Computation from "../Paper/Computation";

import CuratorContext from "../../Context/Curator/curatorContext";
import CuratorHelperContext from "../../Context/CuratorHelpers/curatorHelperContext";
import SwitchFade from "../switchFade";

// Optional section: starts in display mode (with a short prompt when empty),
// so it never blocks or nags a curator whose work is not a calculation.
const ComputationElement = () => {
  const { computation } = useContext(CuratorContext);
  const { editing, setEditing } = useContext(CuratorHelperContext);

  return (
    <SwitchFade
      editing={Boolean(editing.computationInfo)}
      form={<ComputationForm editor={() => setEditing("computationInfo", false)} />}
      display={
        <Computation
          computation={computation}
          editor={() => setEditing("computationInfo", true)}
          defaultOpen={true}
          showEmpty
        />
      }
    />
  );
};

export default ComputationElement;
