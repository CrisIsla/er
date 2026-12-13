"use client";
import {
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  useDisclosure,
} from "@chakra-ui/react";
import { useTranslations } from "next-intl";
import { Fragment } from "react";
import { MdInfoOutline } from "react-icons/md";

/** Whose graduation project the app has been, from the first to the latest. */
const AUTHORS = [
  { name: "Matías López", href: "https://github.com/matias-lg/" },
  { name: "Kathleen Köhler", href: "https://github.com/kathleenkohler/" },
  { name: "Cristóbal Isla", href: "https://github.com/CrisIsla/" },
];

const AboutButton = () => {
  const { isOpen, onOpen, onClose } = useDisclosure();
  const t = useTranslations("home.header.about");

  return (
    <>
      <button
        className="flex items-center text-slate-400  hover:text-slate-300"
        onClick={onOpen}
      >
        <MdInfoOutline size={25} />
      </button>

      <Modal isOpen={isOpen} onClose={onClose}>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>{t("title")}</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <span>{t("developedBy")} </span>
            {AUTHORS.map(({ name, href }, index) => (
              <Fragment key={href}>
                {index > 0 && (
                  <span>
                    {index < AUTHORS.length - 1 ? ", " : ` ${t("and")} `}
                  </span>
                )}
                <a
                  href={href}
                  target="_blank"
                  className="text-blue-500 underline"
                >
                  {name}
                </a>
              </Fragment>
            ))}
            <span> {t("during")} </span>
            <a>Universidad de Chile.</a>
            <br />
            <span>{t("license")}</span>
          </ModalBody>
        </ModalContent>
      </Modal>
    </>
  );
};

export default AboutButton;
